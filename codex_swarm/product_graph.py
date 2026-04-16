from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
from html import unescape
from html.parser import HTMLParser
import hashlib
import json
from pathlib import Path
import re
from typing import Any
from urllib import request
import xml.etree.ElementTree as ET


OFFICIAL_SITE_HOME = "https://everfit.io/"
PRICING_URL = "https://everfit.io/pricing/"
OFFICIAL_SITEMAP_URL = "https://everfit.io/sitemap.xml"
HELP_CENTER_HOME = "https://help.everfit.io/en/"

SOURCE_PRIORITY = {
    "internal_entitlement": 100,
    "pricing": 90,
    "billing_article": 80,
    "help_article": 50,
    "help_collection": 40,
    "marketing": 30,
}

FEATURE_ALIASES: dict[str, tuple[str, ...]] = {
    "feature:ai_workout_builder": ("ai workout builder", "generate workouts from pdf"),
    "feature:api_integrations": ("api integration", "api integrations"),
    "feature:autoflow": ("autoflow", "automation", "automate your training business"),
    "feature:client_management": ("client management", "client list", "add a client"),
    "feature:community_forums": ("community forum", "forums", "leaderboard"),
    "feature:custom_branding": ("custom branding", "branded app", "app icon"),
    "feature:meal_plans": (
        "meal plan",
        "meal plans",
        "recipe book",
        "recipe books",
        "macrosnap",
        "food journal",
    ),
    "feature:on_demand_collections": (
        "on-demand collection",
        "on-demand collections",
        "workout collection",
        "resource collection",
        "resource collections",
    ),
    "feature:on_demand_programs": ("on-demand program", "on-demand programs"),
    "feature:onboarding_flow": ("onboarding flow",),
    "feature:payment_packages": (
        "payment & packages",
        "payments & packages",
        "payment packages",
        "package settings",
        "stripe",
        "purchase process",
    ),
    "feature:sequences": ("sequence", "sequences", "automation with sequences"),
    "feature:team_sharing": ("team sharing", "team features", "teammate"),
    "feature:workout_rearrange": ("workout rearrange", "rearrange workouts"),
    "feature:workout_visibility": ("workout visibility",),
    "feature:zapier_integration": ("zapier", "zapier integration", "zaps"),
}

ENTITLEMENT_ALIASES: dict[str, tuple[str, ...]] = {
    "entitlement:starter_plan": ("starter", "starter plan"),
    "entitlement:pro_plan": ("pro", "pro plan"),
    "entitlement:studio_plan": ("studio", "studio plan"),
    "entitlement:enterprise_plan": ("enterprise", "enterprise plan"),
    "entitlement:automation_add_on": (
        "automation add-on",
        "automation add on",
        "autoflow add-on",
        "autoflow add on",
    ),
    "entitlement:on_demand_collections_add_on": (
        "on-demand collections add-on",
        "on-demand collections add on",
    ),
    "entitlement:payments_packages_add_on": (
        "payment & packages add-on",
        "payment and packages add-on",
        "payments & packages add-on",
        "payments and packages add-on",
    ),
    "entitlement:meal_plans_recipe_books_add_on": (
        "meal plans & recipe books add-on",
        "meal plans and recipe books add-on",
    ),
    "entitlement:zapier_integration_tier": (
        "zapier integration tier",
        "zapier integration tasks",
    ),
}

PERMISSION_ALIASES: dict[str, tuple[str, ...]] = {
    "permission:workspace_owner": ("workspace owner", "account owner", "owner"),
    "permission:admin": ("admin", "admins"),
    "permission:trainer": ("trainer", "trainers"),
    "permission:coach_payment_access": (
        "coach with payment access",
        "coaches with payment access",
        "payment access",
    ),
    "permission:client": ("client", "clients"),
}

SURFACE_ALIASES: dict[str, tuple[str, ...]] = {
    "surface:coach_web_app": ("coach web app", "web platform", "web app"),
    "surface:client_app": ("client app", "client mobile app"),
    "surface:workspace_settings": ("workspace settings",),
    "surface:stripe": ("stripe", "stripe account"),
    "surface:zapier": ("zapier", "zaps"),
}

BILLING_TERMS = re.compile(
    r"\b("
    r"add-?on|billing|charge|fee|free trial|included|package|payment|plan|pricing|"
    r"purchase|subscription|tier|trial|usd|\$"
    r")\b",
    re.IGNORECASE,
)
LIMIT_TERMS = re.compile(
    r"\b("
    r"available as part|billing period|enabled upon request|limit|limited|maximum|max|"
    r"minimum|min|must|no limit|only|quota|reset|select workspaces|up to|unlimited"
    r")\b",
    re.IGNORECASE,
)
PERMISSION_TERMS = re.compile(
    r"\b("
    r"access|admin|client|coach|owner|permission|teammate|trainer|workspace owner"
    r")\b",
    re.IGNORECASE,
)
WORKFLOW_TERMS = re.compile(
    r"\b("
    r"activate|add|assign|cancel|connect|create|enable|navigate|pause|publish|remove|"
    r"set up|setup|sync|turn on|turn off"
    r")\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class SourceDocument:
    id: str
    title: str
    url: str
    source_type: str
    content: str
    metadata: dict[str, Any]


class TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style", "svg", "noscript"}:
            self._skip_depth += 1
            return
        if tag in {"br", "p", "div", "section", "article", "li", "h1", "h2", "h3", "tr"}:
            self._chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style", "svg", "noscript"} and self._skip_depth > 0:
            self._skip_depth -= 1
            return
        if tag in {"p", "div", "section", "article", "li", "h1", "h2", "h3", "tr"}:
            self._chunks.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth:
            return
        stripped = data.strip()
        if stripped:
            self._chunks.append(stripped)

    def text(self) -> str:
        return clean_text(" ".join(self._chunks))


class LinkExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "a":
            return
        for key, value in attrs:
            if key == "href" and value:
                self.links.append(value)


def clean_text(text: str) -> str:
    normalized = unescape(text)
    normalized = normalized.replace("\xa0", " ")
    normalized = re.sub(r"[ \t]+", " ", normalized)
    normalized = re.sub(r" *\n *", "\n", normalized)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)
    return normalized.strip()


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")
    return slug or hashlib.sha1(value.encode("utf-8")).hexdigest()[:12]


def stable_id(prefix: str, value: str) -> str:
    return f"{prefix}:{hashlib.sha1(value.encode('utf-8')).hexdigest()[:16]}"


def split_claims(text: str) -> list[str]:
    compact = " ".join(text.split())
    if not compact:
        return []
    chunks = re.split(r"(?<=[.!?])\s+|\n+", compact)
    claims: list[str] = []
    for chunk in chunks:
        claim = chunk.strip(" -•\t")
        if len(claim) < 24 or len(claim) > 520:
            continue
        claims.append(claim)
    return claims


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Build an Everfit product dependency graph from help-center docs and official site evidence."
    )
    parser.add_argument(
        "--help-graph",
        default="data/everfit_help_graph.json",
        help="Path to the existing help-center document graph JSON.",
    )
    parser.add_argument(
        "--output",
        default="data/everfit_product_graph.json",
        help="Path to write the product dependency graph JSON.",
    )
    parser.add_argument(
        "--official-page",
        action="append",
        default=[],
        help="Official everfit.io page to crawl. Can be passed multiple times.",
    )
    parser.add_argument(
        "--crawl-official-sitemap",
        action="store_true",
        help="Also discover pages from everfit.io/sitemap.xml.",
    )
    parser.add_argument(
        "--official-limit",
        type=int,
        default=60,
        help="Maximum official everfit.io pages to fetch when crawling the sitemap.",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=30,
        help="HTTP timeout in seconds for official page crawling.",
    )
    parser.add_argument(
        "--entitlement-seed",
        default="data/everfit_entitlement_seed.json",
        help="Optional JSON file with curated entitlement/billing facts.",
    )
    return parser


class ProductGraphBuilder:
    def __init__(self, timeout_seconds: int = 30) -> None:
        self.timeout_seconds = timeout_seconds
        self.opener = request.build_opener()
        self.opener.addheaders = [
            ("User-Agent", "everfit-product-graph-ingestor/0.1"),
            ("Accept-Language", "en,en-US;q=0.9"),
        ]

    def build(
        self,
        help_graph_path: str | Path,
        official_pages: list[str],
        crawl_official_sitemap: bool = False,
        official_limit: int = 60,
        entitlement_seed_path: str | Path | None = None,
    ) -> dict[str, Any]:
        sources = self._source_docs_from_help_graph(Path(help_graph_path))
        seed_payload = self._load_entitlement_seed(entitlement_seed_path)
        sources.extend(self._seed_source_docs(seed_payload))
        sources.extend(
            self._crawl_official_sources(
                explicit_urls=official_pages or [PRICING_URL],
                crawl_sitemap=crawl_official_sitemap,
                limit=official_limit,
            )
        )
        return self._build_graph(sources, seed_payload)

    def _load_entitlement_seed(self, seed_path: str | Path | None) -> dict[str, Any]:
        if seed_path is None:
            default_path = Path("data/everfit_entitlement_seed.json")
            seed_path = default_path if default_path.exists() else None
        if seed_path is None:
            return {"sources": [], "facts": []}
        path = Path(seed_path)
        if not path.exists():
            print(f"[warn] entitlement seed not found: {path}")
            return {"sources": [], "facts": []}
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError(f"Entitlement seed must be a JSON object: {path}")
        return {
            "sources": payload.get("sources") if isinstance(payload.get("sources"), list) else [],
            "facts": payload.get("facts") if isinstance(payload.get("facts"), list) else [],
        }

    def _seed_source_docs(self, seed_payload: dict[str, Any]) -> list[SourceDocument]:
        source_docs: list[SourceDocument] = []
        for source in seed_payload.get("sources", []):
            if not isinstance(source, dict):
                continue
            source_id = str(source.get("id", "")).strip()
            title = str(source.get("title", "")).strip()
            url = str(source.get("url", "")).strip()
            if not source_id or not title or not url:
                continue
            source_docs.append(
                SourceDocument(
                    id=source_id,
                    title=title,
                    url=url,
                    source_type=str(source.get("source_type", "internal_entitlement")).strip()
                    or "internal_entitlement",
                    content=clean_text(str(source.get("summary", "")).strip()),
                    metadata={
                        "source": source.get("source", "entitlement_seed"),
                        "seeded": True,
                    },
                )
            )
        return source_docs

    def _source_docs_from_help_graph(self, help_graph_path: Path) -> list[SourceDocument]:
        payload = json.loads(help_graph_path.read_text(encoding="utf-8"))
        source_docs: list[SourceDocument] = []
        for node in payload.get("nodes", []):
            kind = str(node.get("kind", ""))
            if kind not in {"help_article", "help_collection"}:
                continue
            metadata = node.get("metadata") if isinstance(node.get("metadata"), dict) else {}
            url = str(metadata.get("url", "")).strip()
            title = str(node.get("label", "")).strip()
            content = clean_text(
                "\n\n".join(
                    part
                    for part in [
                        str(node.get("summary", "")).strip(),
                        str(node.get("content", "")).strip(),
                    ]
                    if part
                )
            )
            if not url or not title or not content:
                continue
            source_type = "billing_article" if self._looks_like_billing_source(title, content) else kind
            source_docs.append(
                SourceDocument(
                    id=f"source_doc:{slugify(url)}",
                    title=title,
                    url=url,
                    source_type=source_type,
                    content=content,
                    metadata={
                        "source": HELP_CENTER_HOME,
                        "source_kind": kind,
                        "collection_name": metadata.get("collection_name", ""),
                        "last_updated": metadata.get("last_updated", ""),
                    },
                )
            )
        return source_docs

    def _crawl_official_sources(
        self,
        explicit_urls: list[str],
        crawl_sitemap: bool,
        limit: int,
    ) -> list[SourceDocument]:
        urls = list(dict.fromkeys([self._normalize_url(url) for url in explicit_urls if url.strip()]))
        if crawl_sitemap:
            urls.extend(url for url in self._discover_official_urls() if url not in urls)
        urls = urls[: max(1, limit)]

        sources: list[SourceDocument] = []
        seen_urls: set[str] = set()
        index = 0
        while index < len(urls) and len(sources) < max(1, limit):
            url = urls[index]
            index += 1
            if url in seen_urls:
                continue
            seen_urls.add(url)
            try:
                title, content, links = self._fetch_official_page(url)
            except Exception as exc:
                print(f"[warn] failed to fetch official page: {url} -> {exc}")
                continue
            if not content:
                continue
            if crawl_sitemap:
                for link in links:
                    normalized_link = self._normalize_url(link)
                    if (
                        normalized_link.startswith(OFFICIAL_SITE_HOME)
                        and self._is_relevant_official_url(normalized_link)
                        and normalized_link not in seen_urls
                        and normalized_link not in urls
                    ):
                        urls.append(normalized_link)
            source_type = "pricing" if url.rstrip("/") == PRICING_URL.rstrip("/") else "marketing"
            sources.append(
                SourceDocument(
                    id=f"source_doc:{slugify(url)}",
                    title=title or url,
                    url=url,
                    source_type=source_type,
                    content=content,
                    metadata={
                        "source": OFFICIAL_SITE_HOME,
                    },
                )
            )
        return sources

    def _discover_official_urls(self) -> list[str]:
        try:
            raw = self._fetch_text(OFFICIAL_SITEMAP_URL)
            root = ET.fromstring(raw)
        except Exception as exc:
            print(f"[warn] failed to discover official sitemap: {exc}")
            return []
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        urls = [
            self._normalize_url(loc.text or "")
            for loc in root.findall("sm:url/sm:loc", ns)
            if loc.text
        ]
        if not urls:
            urls = [
                self._normalize_url(loc.text or "")
                for loc in root.findall(".//{http://www.sitemaps.org/schemas/sitemap/0.9}loc")
                if loc.text
            ]
        filtered = [
            url
            for url in urls
            if self._is_relevant_official_url(url)
        ]
        return sorted(dict.fromkeys(filtered), key=self._official_url_priority)

    @staticmethod
    def _is_relevant_official_url(url: str) -> bool:
        if not url.startswith(OFFICIAL_SITE_HOME):
            return False
        if any(skip in url for skip in ["/blog/", "/careers", "/terms", "/privacy", "#"]):
            return False
        lowered = url.lower()
        relevant_terms = [
            "addon",
            "automation",
            "custom-branding",
            "enterprise",
            "feature",
            "integration",
            "meal",
            "on-demand",
            "package",
            "payment",
            "pricing",
            "solution",
            "team",
        ]
        return url.rstrip("/") == OFFICIAL_SITE_HOME.rstrip("/") or any(term in lowered for term in relevant_terms)

    @staticmethod
    def _official_url_priority(url: str) -> tuple[int, str]:
        lowered = url.lower()
        if "/pricing" in lowered:
            return (0, url)
        if any(term in lowered for term in ["feature", "solution", "payment", "package", "automation", "enterprise"]):
            return (1, url)
        return (2, url)

    def _fetch_official_page(self, url: str) -> tuple[str, str, list[str]]:
        html = self._fetch_text(url)
        title_match = re.search(r"<title[^>]*>(.*?)</title>", html, re.IGNORECASE | re.DOTALL)
        title = clean_text(title_match.group(1)) if title_match else url
        extractor = TextExtractor()
        extractor.feed(html)
        link_extractor = LinkExtractor()
        link_extractor.feed(html)
        return title, extractor.text(), [self._resolve_url(url, link) for link in link_extractor.links]

    def _fetch_text(self, url: str) -> str:
        with self.opener.open(url, timeout=self.timeout_seconds) as response:
            return response.read().decode("utf-8", errors="replace")

    @staticmethod
    def _normalize_url(url: str) -> str:
        normalized = url.strip()
        if not normalized:
            return normalized
        if normalized.startswith("/"):
            normalized = OFFICIAL_SITE_HOME.rstrip("/") + normalized
        if normalized.startswith("http://everfit.io/"):
            normalized = "https://" + normalized[len("http://") :]
        normalized = normalized.split("#", 1)[0]
        return normalized

    @staticmethod
    def _resolve_url(base_url: str, href: str) -> str:
        if href.startswith("/"):
            return OFFICIAL_SITE_HOME.rstrip("/") + href
        if href.startswith("http"):
            return href
        if href.startswith("#") or href.startswith("mailto:") or href.startswith("tel:"):
            return ""
        return base_url.rstrip("/") + "/" + href

    @staticmethod
    def _looks_like_billing_source(title: str, content: str) -> bool:
        haystack = f"{title}\n{content}".lower()
        return any(
            term in haystack
            for term in [
                "payment",
                "package",
                "pricing",
                "purchase",
                "subscription",
                "free trial",
                "billing",
                "stripe",
                "zapier integration pricing",
            ]
        )

    def _build_graph(self, sources: list[SourceDocument], seed_payload: dict[str, Any]) -> dict[str, Any]:
        nodes: dict[str, dict[str, Any]] = {}
        edges: dict[tuple[str, str, str], dict[str, Any]] = {}

        self._upsert_node(
            nodes,
            {
                "id": "source:everfit_product_knowledge",
                "label": "Everfit Product Knowledge Sources",
                "kind": "knowledge_source",
                "summary": "Official Everfit product, help-center, pricing, billing, and entitlement evidence.",
                "content": "",
                "metadata": {
                    "source": OFFICIAL_SITE_HOME,
                },
            },
        )
        self._seed_taxonomy(nodes, edges)

        for source in sources:
            self._upsert_node(
                nodes,
                {
                    "id": source.id,
                    "label": source.title,
                    "kind": "source_doc",
                    "summary": self._truncate(source.content, 220),
                    "content": source.content,
                    "metadata": {
                        **source.metadata,
                        "url": source.url,
                        "source_type": source.source_type,
                        "source_priority": SOURCE_PRIORITY.get(source.source_type, 10),
                    },
                },
            )
            self._upsert_edge(
                edges,
                "source:everfit_product_knowledge",
                source.id,
                "includes_source",
                "This source contributes evidence to the product knowledge graph.",
            )
            self._link_source_taxonomy(source, nodes, edges)
            self._extract_claims(source, nodes, edges)
        self._add_seed_facts(seed_payload, nodes, edges)

        return {
            "source": "everfit_product_knowledge",
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "stats": {
                "source_doc_count": sum(1 for node in nodes.values() if node["kind"] == "source_doc"),
                "feature_count": sum(1 for node in nodes.values() if node["kind"] == "feature"),
                "entitlement_count": sum(1 for node in nodes.values() if node["kind"] == "entitlement"),
                "limit_count": sum(1 for node in nodes.values() if node["kind"] == "limit"),
                "permission_count": sum(1 for node in nodes.values() if node["kind"] == "permission"),
                "evidence_fact_count": sum(1 for node in nodes.values() if node["kind"] == "evidence_fact"),
                "billing_fact_count": sum(
                    1
                    for node in nodes.values()
                    if node["kind"] == "evidence_fact" and node["metadata"].get("fact_type") == "billing"
                ),
                "seed_fact_count": sum(
                    1
                    for node in nodes.values()
                    if node["kind"] == "evidence_fact" and node["metadata"].get("seeded") is True
                ),
                "edge_count": len(edges),
            },
            "nodes": sorted(nodes.values(), key=lambda node: (node["kind"], node["label"].lower(), node["id"])),
            "edges": sorted(edges.values(), key=lambda edge: (edge["source"], edge["relation"], edge["target"])),
        }

    def _seed_taxonomy(
        self,
        nodes: dict[str, dict[str, Any]],
        edges: dict[tuple[str, str, str], dict[str, Any]],
    ) -> None:
        for feature_id, aliases in FEATURE_ALIASES.items():
            self._upsert_node(
                nodes,
                {
                    "id": feature_id,
                    "label": self._label_from_id(feature_id),
                    "kind": "feature",
                    "summary": f"Everfit feature detected by aliases: {', '.join(aliases[:4])}.",
                    "content": "",
                    "metadata": {
                        "aliases": list(aliases),
                    },
                },
            )
        for entitlement_id, aliases in ENTITLEMENT_ALIASES.items():
            self._upsert_node(
                nodes,
                {
                    "id": entitlement_id,
                    "label": self._label_from_id(entitlement_id),
                    "kind": "entitlement",
                    "summary": f"Plan, package, add-on, or tier detected by aliases: {', '.join(aliases[:4])}.",
                    "content": "",
                    "metadata": {
                        "aliases": list(aliases),
                    },
                },
            )
        for permission_id, aliases in PERMISSION_ALIASES.items():
            self._upsert_node(
                nodes,
                {
                    "id": permission_id,
                    "label": self._label_from_id(permission_id),
                    "kind": "permission",
                    "summary": f"Role or permission detected by aliases: {', '.join(aliases[:4])}.",
                    "content": "",
                    "metadata": {
                        "aliases": list(aliases),
                    },
                },
            )
        for surface_id, aliases in SURFACE_ALIASES.items():
            self._upsert_node(
                nodes,
                {
                    "id": surface_id,
                    "label": self._label_from_id(surface_id),
                    "kind": "surface",
                    "summary": f"Product surface detected by aliases: {', '.join(aliases[:4])}.",
                    "content": "",
                    "metadata": {
                        "aliases": list(aliases),
                    },
                },
            )

        for feature_id in FEATURE_ALIASES:
            self._upsert_edge(edges, "source:everfit_product_knowledge", feature_id, "tracks_feature", "")
        for entitlement_id in ENTITLEMENT_ALIASES:
            self._upsert_edge(edges, "source:everfit_product_knowledge", entitlement_id, "tracks_entitlement", "")

    def _link_source_taxonomy(
        self,
        source: SourceDocument,
        nodes: dict[str, dict[str, Any]],
        edges: dict[tuple[str, str, str], dict[str, Any]],
    ) -> None:
        text = self._search_text(source)
        for feature_id in self._matching_alias_ids(text, FEATURE_ALIASES):
            self._upsert_edge(
                edges,
                source.id,
                feature_id,
                "documents_feature",
                "The source mentions this product feature.",
            )
        for entitlement_id in self._matching_alias_ids(text, ENTITLEMENT_ALIASES):
            self._upsert_edge(
                edges,
                source.id,
                entitlement_id,
                "documents_entitlement",
                "The source mentions this plan, package, add-on, or tier.",
            )
        for permission_id in self._matching_alias_ids(text, PERMISSION_ALIASES):
            self._upsert_edge(
                edges,
                source.id,
                permission_id,
                "documents_permission",
                "The source mentions this role or permission.",
            )
        for surface_id in self._matching_alias_ids(text, SURFACE_ALIASES):
            self._upsert_edge(
                edges,
                source.id,
                surface_id,
                "documents_surface",
                "The source mentions this product surface.",
            )

    def _extract_claims(
        self,
        source: SourceDocument,
        nodes: dict[str, dict[str, Any]],
        edges: dict[tuple[str, str, str], dict[str, Any]],
    ) -> None:
        for claim in split_claims(source.content):
            fact_type = self._fact_type(claim, source.source_type)
            if not fact_type:
                continue
            claim_text = clean_text(claim)
            feature_ids = self._matching_alias_ids(claim_text, FEATURE_ALIASES)
            entitlement_ids = self._matching_alias_ids(claim_text, ENTITLEMENT_ALIASES)
            permission_ids = self._matching_alias_ids(claim_text, PERMISSION_ALIASES)
            surface_ids = self._matching_alias_ids(claim_text, SURFACE_ALIASES)
            if fact_type in {"billing", "limit", "permission"} and not (
                feature_ids or entitlement_ids or permission_ids or source.source_type in {"pricing", "billing_article"}
            ):
                continue

            fact_id = stable_id("fact", f"{source.url}\n{claim_text}")
            self._upsert_node(
                nodes,
                {
                    "id": fact_id,
                    "label": self._truncate(claim_text, 90),
                    "kind": "evidence_fact",
                    "summary": claim_text,
                    "content": claim_text,
                    "metadata": {
                        "fact_type": fact_type,
                        "source_doc_id": source.id,
                        "source_url": source.url,
                        "source_type": source.source_type,
                        "source_priority": SOURCE_PRIORITY.get(source.source_type, 10),
                        "review_status": self._review_status(fact_type, source.source_type),
                    },
                },
            )
            self._upsert_edge(edges, fact_id, source.id, "supported_by", "This fact is supported by the source document.")

            for feature_id in feature_ids:
                relation = "has_billing_fact" if fact_type == "billing" else "has_dependency_fact"
                self._upsert_edge(edges, feature_id, fact_id, relation, "This feature is constrained or described by the fact.")
            for entitlement_id in entitlement_ids:
                self._upsert_edge(edges, fact_id, entitlement_id, "references_entitlement", "This fact references an entitlement.")
            for permission_id in permission_ids:
                self._upsert_edge(edges, fact_id, permission_id, "references_permission", "This fact references a role or permission.")
            for surface_id in surface_ids:
                self._upsert_edge(edges, fact_id, surface_id, "references_surface", "This fact references a product surface.")
            if fact_type == "limit":
                limit_id = stable_id("limit", claim_text)
                self._upsert_node(
                    nodes,
                    {
                        "id": limit_id,
                        "label": self._truncate(claim_text, 90),
                        "kind": "limit",
                        "summary": claim_text,
                        "content": "",
                        "metadata": {
                            "source_doc_id": source.id,
                            "source_url": source.url,
                        },
                    },
                )
                self._upsert_edge(edges, fact_id, limit_id, "states_limit", "This fact states a limit or quota.")

    def _add_seed_facts(
        self,
        seed_payload: dict[str, Any],
        nodes: dict[str, dict[str, Any]],
        edges: dict[tuple[str, str, str], dict[str, Any]],
    ) -> None:
        for fact in seed_payload.get("facts", []):
            if not isinstance(fact, dict):
                continue
            claim = clean_text(str(fact.get("claim", "")).strip())
            source_id = str(fact.get("source_id", "")).strip()
            if not claim or not source_id:
                continue
            fact_type = str(fact.get("fact_type", "")).strip() or "billing"
            fact_id = str(fact.get("id", "")).strip() or stable_id("fact", f"{source_id}\n{claim}")
            source_metadata = nodes.get(source_id, {}).get("metadata", {})
            self._upsert_node(
                nodes,
                {
                    "id": fact_id,
                    "label": self._truncate(claim, 90),
                    "kind": "evidence_fact",
                    "summary": claim,
                    "content": claim,
                    "metadata": {
                        "fact_type": fact_type,
                        "source_doc_id": source_id,
                        "source_url": source_metadata.get("url", ""),
                        "source_type": source_metadata.get("source_type", "internal_entitlement"),
                        "source_priority": source_metadata.get(
                            "source_priority",
                            SOURCE_PRIORITY.get("internal_entitlement", 100),
                        ),
                        "review_status": str(fact.get("review_status", "")).strip() or "needs_review",
                        "seeded": True,
                    },
                },
            )
            if source_id in nodes:
                self._upsert_edge(
                    edges,
                    fact_id,
                    source_id,
                    "supported_by",
                    "This seeded fact is supported by the source document.",
                )
            for feature_id in self._normalize_ids(fact.get("feature_ids"), FEATURE_ALIASES):
                relation = "has_billing_fact" if fact_type == "billing" else "has_dependency_fact"
                self._upsert_edge(edges, feature_id, fact_id, relation, "This seeded fact constrains or describes the feature.")
            for entitlement_id in self._normalize_ids(fact.get("entitlement_ids"), ENTITLEMENT_ALIASES):
                self._upsert_edge(edges, fact_id, entitlement_id, "references_entitlement", "This seeded fact references an entitlement.")
            for permission_id in self._normalize_ids(fact.get("permission_ids"), PERMISSION_ALIASES):
                self._upsert_edge(edges, fact_id, permission_id, "references_permission", "This seeded fact references a role or permission.")
            for surface_id in self._normalize_ids(fact.get("surface_ids"), SURFACE_ALIASES):
                self._upsert_edge(edges, fact_id, surface_id, "references_surface", "This seeded fact references a product surface.")
            if fact_type == "limit":
                limit_id = stable_id("limit", claim)
                self._upsert_node(
                    nodes,
                    {
                        "id": limit_id,
                        "label": self._truncate(claim, 90),
                        "kind": "limit",
                        "summary": claim,
                        "content": "",
                        "metadata": {
                            "source_doc_id": source_id,
                            "seeded": True,
                        },
                    },
                )
                self._upsert_edge(edges, fact_id, limit_id, "states_limit", "This seeded fact states a limit or quota.")

    @staticmethod
    def _normalize_ids(raw_ids: Any, allowed_ids: dict[str, tuple[str, ...]]) -> list[str]:
        if not isinstance(raw_ids, list):
            return []
        normalized: list[str] = []
        for raw_id in raw_ids:
            item_id = str(raw_id).strip()
            if item_id in allowed_ids and item_id not in normalized:
                normalized.append(item_id)
        return normalized

    @staticmethod
    def _search_text(source: SourceDocument) -> str:
        return f"{source.title}\n{source.content}".lower()

    @staticmethod
    def _matching_alias_ids(text: str, alias_map: dict[str, tuple[str, ...]]) -> list[str]:
        lowered = text.lower()
        matches: list[str] = []
        for item_id, aliases in alias_map.items():
            if any(re.search(rf"(?<![a-z0-9]){re.escape(alias.lower())}(?![a-z0-9])", lowered) for alias in aliases):
                matches.append(item_id)
        return matches

    @staticmethod
    def _fact_type(claim: str, source_type: str) -> str:
        if source_type == "pricing" or BILLING_TERMS.search(claim):
            return "billing"
        if LIMIT_TERMS.search(claim):
            return "limit"
        if PERMISSION_TERMS.search(claim):
            return "permission"
        if WORKFLOW_TERMS.search(claim):
            return "workflow"
        return ""

    @staticmethod
    def _review_status(fact_type: str, source_type: str) -> str:
        if source_type == "internal_entitlement":
            return "verified"
        if fact_type == "billing":
            return "needs_review"
        if fact_type in {"limit", "permission"} and source_type in {"pricing", "billing_article"}:
            return "needs_review"
        return "extracted"

    @staticmethod
    def _label_from_id(value: str) -> str:
        raw = value.split(":", 1)[-1]
        return raw.replace("_", " ").title()

    @staticmethod
    def _truncate(text: str, max_chars: int) -> str:
        compact = " ".join(text.split())
        if len(compact) <= max_chars:
            return compact
        return compact[: max_chars - 3].rstrip() + "..."

    @staticmethod
    def _upsert_node(nodes: dict[str, dict[str, Any]], node: dict[str, Any]) -> None:
        nodes[node["id"]] = node

    @staticmethod
    def _upsert_edge(
        edges: dict[tuple[str, str, str], dict[str, Any]],
        source: str,
        target: str,
        relation: str,
        summary: str,
    ) -> None:
        edges[(source, target, relation)] = {
            "source": source,
            "target": target,
            "relation": relation,
            "summary": summary,
        }


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    builder = ProductGraphBuilder(timeout_seconds=args.timeout)
    graph = builder.build(
        help_graph_path=args.help_graph,
        official_pages=args.official_page,
        crawl_official_sitemap=args.crawl_official_sitemap,
        official_limit=args.official_limit,
        entitlement_seed_path=args.entitlement_seed,
    )
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(graph, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(
        "Wrote product graph to "
        f"{output_path} with {graph['stats']['source_doc_count']} sources, "
        f"{graph['stats']['feature_count']} features, "
        f"{graph['stats']['evidence_fact_count']} evidence facts, "
        f"{graph['stats']['billing_fact_count']} billing facts."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
