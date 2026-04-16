from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import datetime, timezone
from html import unescape
import json
from pathlib import Path
import re
from typing import Any
from urllib import request
import xml.etree.ElementTree as ET


HELP_CENTER_HOME = "https://help.everfit.io/en/"
SITEMAP_URL = "https://help.everfit.io/sitemap.xml"
NEXT_DATA_PATTERN = re.compile(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)
TAG_PATTERN = re.compile(r"<[^>]+>")


@dataclass(frozen=True)
class CollectionRecord:
    id: str
    name: str
    description: str
    url: str
    article_count: int
    article_summaries: list[dict[str, Any]]


@dataclass(frozen=True)
class ArticleRecord:
    id: str
    title: str
    description: str
    url: str
    collection_id: str
    author: str
    last_updated: str
    related_articles: list[dict[str, Any]]
    breadcrumbs: list[dict[str, str]]
    content: str
    media_assets: list[dict[str, Any]]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Ingest Everfit Help Center content into a SwarmVault graph."
    )
    parser.add_argument(
        "--output",
        default="data/everfit_help_graph.json",
        help="Path to the generated graph JSON file",
    )
    parser.add_argument(
        "--locale",
        default="en",
        help="Help Center locale to ingest. Default: en",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=0,
        help="Optional cap on the number of article URLs to fetch",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=6,
        help="Number of concurrent fetch workers",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=30,
        help="HTTP timeout in seconds",
    )
    return parser


class EverfitHelpCenterIngestor:
    def __init__(self, locale: str = "en", workers: int = 6, timeout_seconds: int = 30) -> None:
        self.locale = locale
        self.workers = max(1, workers)
        self.timeout_seconds = timeout_seconds
        self.opener = request.build_opener()
        self.opener.addheaders = [
            ("User-Agent", "everfit-codex-ingestor/0.1"),
            ("Accept-Language", f"{locale},en;q=0.9"),
        ]

    def discover_urls(self) -> tuple[list[str], list[str]]:
        root = ET.fromstring(self._fetch_text(SITEMAP_URL))
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        urls = [loc.text.strip() for loc in root.findall("sm:url/sm:loc", ns) if loc.text]
        article_urls = sorted(
            url for url in urls if f"/{self.locale}/articles/" in url
        )
        collection_urls = sorted(
            url for url in urls if f"/{self.locale}/collections/" in url
        )
        return article_urls, collection_urls

    def ingest(self, article_limit: int = 0) -> dict[str, Any]:
        article_urls, collection_urls = self.discover_urls()
        if article_limit > 0:
            article_urls = article_urls[:article_limit]

        collections = self._fetch_records(
            collection_urls, self._fetch_collection, label="collections"
        )
        articles = self._fetch_records(
            article_urls, self._fetch_article, label="articles"
        )
        graph = self._build_graph(
            collections=[record for record in collections if isinstance(record, CollectionRecord)],
            articles=[record for record in articles if isinstance(record, ArticleRecord)],
            discovered_article_urls=article_urls,
            discovered_collection_urls=collection_urls,
        )
        return graph

    def _fetch_records(self, urls: list[str], loader: Any, label: str) -> list[Any]:
        if not urls:
            return []

        records: list[Any] = []
        with ThreadPoolExecutor(max_workers=self.workers) as executor:
            future_map = {executor.submit(loader, url): url for url in urls}
            for future in as_completed(future_map):
                url = future_map[future]
                try:
                    records.append(future.result())
                except Exception as exc:
                    print(f"[warn] failed to fetch {label[:-1]}: {url} -> {exc}")
        return records

    def _fetch_collection(self, url: str) -> CollectionRecord:
        page_props = self._fetch_page_props(url)
        collection = page_props["collection"]
        return CollectionRecord(
            id=str(collection["id"]),
            name=collection["name"],
            description=self._clean_text(collection.get("description", "")),
            url=collection["url"],
            article_count=int(collection.get("articleCount", 0)),
            article_summaries=collection.get("articleSummaries", []),
        )

    def _fetch_article(self, url: str) -> ArticleRecord:
        page_props = self._fetch_page_props(url)
        article = page_props["articleContent"]
        author = article.get("author") or {}
        blocks = article.get("blocks") or []
        content = "\n\n".join(
            chunk for chunk in (self._block_to_text(block) for block in blocks) if chunk
        )
        media_assets = self._extract_media_assets(blocks)
        return ArticleRecord(
            id=str(article["articleId"]),
            title=self._clean_text(article["title"]),
            description=self._clean_text(article.get("description", "")),
            url=url,
            collection_id=str(article.get("collectionId", "")),
            author=author.get("name", ""),
            last_updated=article.get("lastUpdatedISO", ""),
            related_articles=article.get("relatedArticles") or [],
            breadcrumbs=self._extract_breadcrumbs(page_props.get("breadcrumbs") or []),
            content=content,
            media_assets=media_assets,
        )

    def _fetch_page_props(self, url: str) -> dict[str, Any]:
        html = self._fetch_text(url)
        match = NEXT_DATA_PATTERN.search(html)
        if not match:
            raise RuntimeError("Missing __NEXT_DATA__ payload")
        payload = json.loads(match.group(1))
        return payload["props"]["pageProps"]

    def _fetch_text(self, url: str) -> str:
        with self.opener.open(url, timeout=self.timeout_seconds) as response:
            return response.read().decode("utf-8", errors="replace")

    def _build_graph(
        self,
        collections: list[CollectionRecord],
        articles: list[ArticleRecord],
        discovered_article_urls: list[str],
        discovered_collection_urls: list[str],
    ) -> dict[str, Any]:
        collection_name_by_id = {collection.id: collection.name for collection in collections}
        article_by_id = {article.id: article for article in articles}
        collection_meta_by_id: dict[str, dict[str, Any]] = {
            collection.id: {
                "name": collection.name,
                "url": collection.url,
                "description": collection.description,
                "article_count": collection.article_count,
                "source_kind": "sitemap",
            }
            for collection in collections
        }
        collection_hierarchy: set[tuple[str, str]] = set()

        for article in articles:
            for index, breadcrumb in enumerate(article.breadcrumbs):
                collection_id = breadcrumb["id"]
                if not collection_id:
                    continue
                entry = collection_meta_by_id.setdefault(
                    collection_id,
                    {
                        "name": breadcrumb["name"] or f"Collection {collection_id}",
                        "url": breadcrumb["url"],
                        "description": "",
                        "article_count": 0,
                        "source_kind": "article_breadcrumb",
                    },
                )
                if breadcrumb["name"] and (
                    not entry.get("name") or entry["name"].startswith("Collection ")
                ):
                    entry["name"] = breadcrumb["name"]
                if breadcrumb["url"] and not entry.get("url"):
                    entry["url"] = breadcrumb["url"]

                if index > 0:
                    parent_id = article.breadcrumbs[index - 1]["id"]
                    if parent_id and parent_id != collection_id:
                        collection_hierarchy.add((parent_id, collection_id))

        collection_name_by_id = {
            collection_id: meta["name"]
            for collection_id, meta in collection_meta_by_id.items()
        }

        nodes: list[dict[str, Any]] = [
            {
                "id": "source:everfit_help_center",
                "label": "Everfit Help Center",
                "kind": "knowledge_source",
                "summary": "Official Everfit product help center articles and collections.",
                "content": "",
                "metadata": {
                    "url": HELP_CENTER_HOME,
                    "source": HELP_CENTER_HOME,
                    "article_count": len(articles),
                },
            }
        ]
        edges: list[dict[str, Any]] = []

        for collection_id, meta in sorted(
            collection_meta_by_id.items(), key=lambda item: item[1]["name"].lower()
        ):
            description = meta.get("description", "")
            article_count = int(meta.get("article_count", 0))
            is_sitemap_collection = meta.get("source_kind") == "sitemap"
            nodes.append(
                {
                    "id": f"collection:{collection_id}",
                    "label": meta["name"],
                    "kind": "help_collection",
                    "summary": description
                    or (
                        f"Everfit Help Center collection with {article_count} articles."
                        if article_count
                        else "Everfit Help Center collection discovered from article breadcrumbs."
                    ),
                    "content": "",
                    "metadata": {
                        "url": meta.get("url", ""),
                        "article_count": article_count,
                        "collection_source": meta.get("source_kind", "unknown"),
                        "source": HELP_CENTER_HOME,
                    },
                }
            )
            edges.append(
                {
                    "source": "source:everfit_help_center",
                    "target": f"collection:{collection_id}",
                    "relation": "hosts",
                    "summary": (
                        "This collection is part of the Everfit Help Center."
                        if is_sitemap_collection
                        else "This collection was discovered from article breadcrumb metadata."
                    ),
                }
            )

        for parent_id, child_id in sorted(collection_hierarchy):
            edges.append(
                {
                    "source": f"collection:{parent_id}",
                    "target": f"collection:{child_id}",
                    "relation": "groups",
                    "summary": "Parent collection groups this subcollection in the Help Center navigation.",
                }
            )

        for article in sorted(articles, key=lambda item: item.title.lower()):
            summary = article.description or self._truncate(article.content, 240)
            collection_name = collection_name_by_id.get(article.collection_id, "")
            nodes.append(
                {
                    "id": f"article:{article.id}",
                    "label": article.title,
                    "kind": "help_article",
                    "summary": summary,
                    "content": article.content,
                    "metadata": {
                        "url": article.url,
                        "collection_name": collection_name,
                        "last_updated": article.last_updated,
                        "author": article.author,
                        "source": HELP_CENTER_HOME,
                        "media_assets": article.media_assets,
                    },
                }
            )
            if article.collection_id:
                edges.append(
                    {
                        "source": f"collection:{article.collection_id}",
                        "target": f"article:{article.id}",
                        "relation": "contains",
                        "summary": "This article belongs to the collection.",
                    }
                )
            for related in article.related_articles:
                related_url = related.get("url", "")
                related_id = self._article_id_from_url(related_url)
                if not related_id or related_id == article.id or related_id not in article_by_id:
                    continue
                edges.append(
                    {
                        "source": f"article:{article.id}",
                        "target": f"article:{related_id}",
                        "relation": "related_to",
                        "summary": "Related article suggested by the help center.",
                    }
                )

        return {
            "source": HELP_CENTER_HOME,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "stats": {
                "locale": self.locale,
                "discovered_article_url_count": len(discovered_article_urls),
                "discovered_collection_url_count": len(discovered_collection_urls),
                "fetched_article_count": len(articles),
                "fetched_collection_count": len(collections),
                "collection_node_count": len(collection_meta_by_id),
            },
            "nodes": nodes,
            "edges": self._dedupe_edges(edges),
        }

    @staticmethod
    def _block_to_text(block: dict[str, Any]) -> str:
        block_type = block.get("type")
        if block_type in {"paragraph", "heading", "subheading", "quote", "callout"}:
            return EverfitHelpCenterIngestor._clean_text(block.get("text", ""))

        if block_type in {"orderedNestedList", "unorderedNestedList"}:
            ordered = block_type == "orderedNestedList"
            lines: list[str] = []
            for index, item in enumerate(block.get("items") or [], start=1):
                parts = [
                    EverfitHelpCenterIngestor._block_to_text(child)
                    for child in item.get("content") or []
                    if isinstance(child, dict)
                ]
                parts = [part for part in parts if part]
                if not parts:
                    continue
                prefix = f"{index}. " if ordered else "- "
                lines.append(prefix + " ".join(parts))
            if lines:
                return "\n".join(lines)
            return EverfitHelpCenterIngestor._clean_text(block.get("text", ""))

        text_value = EverfitHelpCenterIngestor._clean_text(block.get("text", ""))
        if text_value:
            return text_value

        nested: list[str] = []
        for value in block.values():
            if isinstance(value, dict):
                nested_text = EverfitHelpCenterIngestor._block_to_text(value)
                if nested_text:
                    nested.append(nested_text)
            elif isinstance(value, list):
                for item in value:
                    if isinstance(item, dict):
                        nested_text = EverfitHelpCenterIngestor._block_to_text(item)
                        if nested_text:
                            nested.append(nested_text)
        return "\n".join(nested)

    @classmethod
    def _extract_media_assets(cls, blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        assets: list[dict[str, Any]] = []
        current_heading = ""
        for index, block in enumerate(blocks):
            if not isinstance(block, dict):
                continue
            block_type = str(block.get("type", ""))
            if block_type in {"heading", "subheading"}:
                heading = cls._clean_text(str(block.get("text", "")))
                if heading:
                    current_heading = heading
            assets.extend(
                cls._media_assets_from_block(
                    block=block,
                    block_index=index,
                    heading=current_heading,
                )
            )
        return cls._dedupe_media_assets(assets)

    @classmethod
    def _media_assets_from_block(
        cls,
        block: dict[str, Any],
        block_index: int,
        heading: str,
    ) -> list[dict[str, Any]]:
        assets: list[dict[str, Any]] = []
        block_type = str(block.get("type", ""))
        url = cls._media_url_from_block(block)
        if url and cls._is_media_block(block_type, url):
            kind = cls._media_kind(block_type, url)
            asset: dict[str, Any] = {
                "kind": kind,
                "url": url,
                "block_index": block_index,
            }
            if heading:
                asset["heading"] = heading
            for key in ["width", "height", "alt", "caption", "previewUrl", "thumbnailUrl"]:
                value = block.get(key)
                if value not in ("", None, [], {}):
                    asset[key] = value
            assets.append(asset)

        for value in block.values():
            if isinstance(value, dict):
                assets.extend(
                    cls._media_assets_from_block(
                        block=value,
                        block_index=block_index,
                        heading=heading,
                    )
                )
            elif isinstance(value, list):
                for item in value:
                    if isinstance(item, dict):
                        assets.extend(
                            cls._media_assets_from_block(
                                block=item,
                                block_index=block_index,
                                heading=heading,
                            )
                        )
        return assets

    @staticmethod
    def _media_url_from_block(block: dict[str, Any]) -> str:
        for key in ["url", "src", "href", "imageUrl", "videoUrl", "originalUrl"]:
            value = block.get(key)
            if isinstance(value, str) and value.startswith(("http://", "https://")):
                return value.strip()
        return ""

    @staticmethod
    def _is_media_block(block_type: str, url: str) -> bool:
        if block_type in {"image", "video", "videoPlayer", "embed", "iframe"}:
            return True
        return bool(
            re.search(
                r"\.(png|jpe?g|gif|webp|mp4|mov|webm)(\?|$)",
                url,
                re.IGNORECASE,
            )
        )

    @staticmethod
    def _media_kind(block_type: str, url: str) -> str:
        if block_type in {"video", "videoPlayer"} or re.search(
            r"\.(mp4|mov|webm)(\?|$)",
            url,
            re.IGNORECASE,
        ):
            return "video"
        if block_type in {"embed", "iframe"}:
            return "embed"
        return "image"

    @staticmethod
    def _dedupe_media_assets(assets: list[dict[str, Any]]) -> list[dict[str, Any]]:
        deduped: list[dict[str, Any]] = []
        seen: set[str] = set()
        for asset in assets:
            url = str(asset.get("url", "")).strip()
            if not url or url in seen:
                continue
            seen.add(url)
            deduped.append(asset)
        return deduped

    @staticmethod
    def _clean_text(text: str) -> str:
        if not text:
            return ""
        normalized = re.sub(r"(?i)<br\s*/?>", "\n", text)
        normalized = TAG_PATTERN.sub("", normalized)
        normalized = unescape(normalized)
        normalized = normalized.replace("\xa0", " ")
        normalized = normalized.replace("\r\n", "\n").replace("\r", "\n")
        normalized = re.sub(r"[ \t]+", " ", normalized)
        normalized = re.sub(r" *\n *", "\n", normalized)
        normalized = re.sub(r"\n{3,}", "\n\n", normalized)
        return normalized.strip()

    @staticmethod
    def _article_id_from_url(url: str) -> str:
        match = re.search(r"/articles/(\d+)-", url)
        return match.group(1) if match else ""

    @staticmethod
    def _collection_id_from_url(url: str) -> str:
        match = re.search(r"/collections/(\d+)-", url)
        return match.group(1) if match else ""

    @classmethod
    def _extract_breadcrumbs(cls, breadcrumbs: list[dict[str, Any]]) -> list[dict[str, str]]:
        extracted: list[dict[str, str]] = []
        for breadcrumb in breadcrumbs:
            if not isinstance(breadcrumb, dict):
                continue
            url = str(breadcrumb.get("url", "")).strip()
            name = cls._clean_text(str(breadcrumb.get("name", "")).strip())
            collection_id = cls._collection_id_from_url(url)
            if not collection_id:
                continue
            extracted.append(
                {
                    "id": collection_id,
                    "name": name,
                    "url": url,
                }
            )
        return extracted

    @staticmethod
    def _truncate(text: str, max_chars: int) -> str:
        compact = " ".join(text.split())
        if len(compact) <= max_chars:
            return compact
        return compact[: max_chars - 3].rstrip() + "..."

    @staticmethod
    def _dedupe_edges(edges: list[dict[str, Any]]) -> list[dict[str, Any]]:
        unique: dict[tuple[str, str, str], dict[str, Any]] = {}
        for edge in edges:
            key = (edge["source"], edge["target"], edge["relation"])
            unique[key] = edge
        return list(unique.values())


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    ingestor = EverfitHelpCenterIngestor(
        locale=args.locale,
        workers=args.workers,
        timeout_seconds=args.timeout,
    )
    graph = ingestor.ingest(article_limit=args.limit)
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(graph, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(
        f"Wrote {graph['stats']['fetched_article_count']} articles and "
        f"{graph['stats']['fetched_collection_count']} collections to {output_path}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
