from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
import json
from pathlib import Path
import re
from typing import Any


TOKEN_PATTERN = re.compile(r"[a-zA-Z0-9_:-]+")
STOPWORDS = {
    "a",
    "an",
    "and",
    "are",
    "can",
    "do",
    "everfit",
    "for",
    "how",
    "i",
    "in",
    "is",
    "my",
    "me",
    "of",
    "on",
    "or",
    "write",
    "the",
    "today",
    "to",
    "with",
    "about",
    "at",
    "once",
    "what",
    "when",
    "where",
    "who",
    "you",
    "your",
}

SYNONYMS = {
    "many": {"multiple", "bulk"},
    "bulk": {"multiple"},
    "clients": {"client"},
    "client": {"clients"},
    "crypto": {"payment", "payments"},
    "food": {"meal", "meals"},
    "foods": {"meal", "meals"},
    "generate": {"generator", "generation"},
    "generator": {"generate", "generation"},
    "generation": {"generate", "generator"},
    "meal": {"food", "foods", "meals"},
    "meals": {"food", "foods", "meal"},
    "pay": {"payment", "payments", "purchase"},
    "subscription": {"payment", "payments", "purchase"},
}

MIN_RELEVANCE_SCORE = 3
QUERY_NORMALIZATION_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"^\s*(how about|what about|tell me about)\s+", re.IGNORECASE), ""),
    (re.compile(r"\bt[aạ]o\s+autoflows?\b", re.IGNORECASE), "create autoflow"),
    (re.compile(r"\bbao\s+nhi[eê]u\s+clients?\b", re.IGNORECASE), "how many clients"),
    (re.compile(r"\bc[oó]\s+th[eể]\s+assign\b", re.IGNORECASE), "can assign"),
    (
        re.compile(
            r"(?=.*\bautoflows?\b)(?=.*\bclients?\b)(?=.*\b(assign|limit|many|number|bao|nhi[eê]u)\b).*",
            re.IGNORECASE,
        ),
        "autoflow multiple clients 100 1000",
    ),
    (re.compile(r"\bclient flow\b", re.IGNORECASE), "autoflow"),
    (re.compile(r"\bautomati(?:ve|on)? client flow\b", re.IGNORECASE), "autoflow"),
    (re.compile(r"\bautomate client flow\b", re.IGNORECASE), "autoflow"),
    (re.compile(r"\bmeal plan generation\b", re.IGNORECASE), "meal plan generator"),
    (re.compile(r"\bfood search\b", re.IGNORECASE), "log meal search"),
    (re.compile(r"\bsearch food\b", re.IGNORECASE), "log meal search"),
]


@dataclass(frozen=True)
class Node:
    id: str
    label: str
    kind: str
    summary: str
    content: str = ""
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Edge:
    source: str
    target: str
    relation: str
    summary: str = ""


@dataclass(frozen=True)
class RetrievalResult:
    seed_nodes: list[Node]
    expanded_nodes: list[Node]
    related_edges: list[Edge]
    context: str
    sources: list["SourceReference"]


@dataclass(frozen=True)
class SourceReference:
    source_id: str
    title: str
    url: str
    kind: str
    media_assets: list[dict[str, Any]] = field(default_factory=list)


class SwarmVault:
    """A lightweight knowledge graph retriever backed by a local JSON file."""

    def __init__(self, nodes: list[Node], edges: list[Edge]) -> None:
        self.nodes = nodes
        self.edges = edges
        self.nodes_by_id = {node.id: node for node in nodes}
        self.adjacency: dict[str, list[Edge]] = defaultdict(list)
        for edge in edges:
            self.adjacency[edge.source].append(edge)
            self.adjacency[edge.target].append(edge)

    @classmethod
    def from_file(cls, path: str | Path) -> "SwarmVault":
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
        nodes = [Node(**item) for item in payload.get("nodes", [])]
        edges = [Edge(**item) for item in payload.get("edges", [])]
        return cls(nodes=nodes, edges=edges)

    def retrieve(self, query: str, top_k: int = 4, hops: int = 1) -> RetrievalResult:
        normalized_query = self._normalize_query(query)
        seed_nodes = self._rank_nodes(normalized_query, top_k=top_k)
        expanded_ids = self._expand([node.id for node in seed_nodes], hops=hops)
        expanded_nodes = [
            self.nodes_by_id[node_id] for node_id in expanded_ids if node_id in self.nodes_by_id
        ]
        related_edges = self._related_edges(expanded_ids)
        context = self._format_context(query, normalized_query, seed_nodes, expanded_nodes, related_edges)
        sources = self._collect_sources(seed_nodes, expanded_nodes)
        return RetrievalResult(
            seed_nodes=seed_nodes,
            expanded_nodes=expanded_nodes,
            related_edges=related_edges,
            context=context,
            sources=sources,
        )

    def _rank_nodes(self, query: str, top_k: int) -> list[Node]:
        query_terms = self._tokenize(query)
        scored: list[tuple[int, str, Node]] = []
        for node in self.nodes:
            label_terms = self._tokenize(node.label)
            summary_terms = self._tokenize(node.summary)
            content_terms = self._tokenize(node.content)
            metadata_terms = self._tokenize(json.dumps(node.metadata, sort_keys=True))
            score = (
                6 * self._score_terms(query_terms, label_terms)
                + 3 * self._score_terms(query_terms, summary_terms)
                + self._score_terms(query_terms, content_terms)
                + self._score_terms(query_terms, metadata_terms)
            )
            label_lower = node.label.lower()
            if query_terms and all(term in label_terms for term in query_terms):
                score += 10
            if query.lower() in label_lower:
                score += 20
            scored.append((score, node.label.lower(), node))

        ranked = sorted(scored, key=lambda item: (-item[0], item[1]))
        best = [node for score, _, node in ranked if score >= MIN_RELEVANCE_SCORE]
        return best[:top_k]

    def _expand(self, node_ids: list[str], hops: int) -> list[str]:
        seen: set[str] = set(node_ids)
        frontier = list(node_ids)
        for _ in range(max(0, hops)):
            next_frontier: list[str] = []
            for node_id in frontier:
                for edge in self.adjacency.get(node_id, []):
                    neighbor = edge.target if edge.source == node_id else edge.source
                    if neighbor not in seen:
                        seen.add(neighbor)
                        next_frontier.append(neighbor)
            frontier = next_frontier
            if not frontier:
                break
        return list(seen)

    def _related_edges(self, node_ids: list[str]) -> list[Edge]:
        node_set = set(node_ids)
        unique: dict[tuple[str, str, str], Edge] = {}
        for edge in self.edges:
            if edge.source in node_set and edge.target in node_set:
                key = (edge.source, edge.target, edge.relation)
                unique[key] = edge
        return list(unique.values())

    def _format_context(
        self,
        original_query: str,
        retrieval_query: str,
        seed_nodes: list[Node],
        expanded_nodes: list[Node],
        related_edges: list[Edge],
    ) -> str:
        seed_ids = {node.id for node in seed_nodes}
        node_lines = []
        for node in sorted(expanded_nodes, key=lambda item: (item.id not in seed_ids, item.label.lower())):
            prefix = "*" if node.id in seed_ids else "-"
            metadata = self._format_metadata(node.metadata)
            excerpt = self._excerpt(node.content)
            line = f"{prefix} {node.label} [{node.kind}] ({node.id}): {node.summary}"
            if excerpt:
                line += f" | excerpt: {excerpt}"
            if metadata:
                line += f" | metadata: {metadata}"
            node_lines.append(line)

        edge_lines = []
        for edge in sorted(related_edges, key=lambda item: (item.source, item.target, item.relation)):
            summary = f" ({edge.summary})" if edge.summary else ""
            edge_lines.append(
                f"- {edge.source} --{edge.relation}--> {edge.target}{summary}"
            )

        return "\n".join(
            [
                f"Query: {original_query}",
                *([f"Normalized retrieval query: {retrieval_query}"] if retrieval_query != original_query else []),
                "",
                "Relevant nodes:",
                *(node_lines or ["- No relevant Everfit help-center nodes matched this query."]),
                "",
                "Relevant edges:",
                *(edge_lines or ["- No matching edges found"]),
            ]
        )

    @staticmethod
    def _normalize_query(query: str) -> str:
        normalized = " ".join(query.split()).strip()
        for pattern, replacement in QUERY_NORMALIZATION_RULES:
            normalized = pattern.sub(replacement, normalized)
        return " ".join(normalized.split()).strip() or query.strip()

    @staticmethod
    def _tokenize(text: str) -> set[str]:
        tokens = {
            token
            for token in (match.group(0).lower() for match in TOKEN_PATTERN.finditer(text))
            if len(token) > 1 and token not in STOPWORDS
        }
        expanded = set(tokens)
        for token in tokens:
            expanded.update(SYNONYMS.get(token, set()))
            if token.endswith("s") and len(token) > 3:
                expanded.add(token[:-1])
        return expanded

    @staticmethod
    def _score_terms(query_terms: set[str], doc_terms: set[str]) -> int:
        if not query_terms or not doc_terms:
            return 0
        overlap = len(query_terms & doc_terms)
        if overlap == 0:
            return 0
        return overlap

    @staticmethod
    def _collect_sources(
        seed_nodes: list[Node],
        expanded_nodes: list[Node],
        max_sources: int = 6,
    ) -> list[SourceReference]:
        references: list[SourceReference] = []
        seen_urls: set[str] = set()
        candidates = seed_nodes + [
            node for node in expanded_nodes if node.id not in {seed.id for seed in seed_nodes}
        ]
        kind_priority = {
            "help_article": 0,
            "help_collection": 1,
            "knowledge_source": 2,
        }
        prioritized_candidates = [
            node
            for _, _, node in sorted(
                (
                    (kind_priority.get(node.kind, 9), index, node)
                    for index, node in enumerate(candidates)
                ),
                key=lambda item: (item[0], item[1]),
            )
        ]

        for node in prioritized_candidates:
            url = str(node.metadata.get("url", "")).strip()
            if not url or url in seen_urls:
                continue
            seen_urls.add(url)
            references.append(
                SourceReference(
                    source_id=f"S{len(references) + 1}",
                    title=node.label,
                    url=url,
                    kind=node.kind,
                    media_assets=SwarmVault._media_assets(node.metadata),
                )
            )
            if len(references) >= max_sources:
                break

        return references

    @staticmethod
    def _media_assets(metadata: dict[str, Any]) -> list[dict[str, Any]]:
        raw_assets = metadata.get("media_assets", [])
        if not isinstance(raw_assets, list):
            return []
        return [asset for asset in raw_assets if isinstance(asset, dict)]

    @staticmethod
    def _excerpt(text: str, max_chars: int = 400) -> str:
        compact = " ".join(text.split())
        if not compact:
            return ""
        if len(compact) <= max_chars:
            return compact
        return compact[: max_chars - 3].rstrip() + "..."

    @staticmethod
    def _format_metadata(metadata: dict[str, Any]) -> str:
        if not metadata:
            return ""

        preferred_keys = [
            "url",
            "collection_name",
            "last_updated",
            "author",
            "article_count",
            "source",
        ]
        parts: list[str] = []
        for key in preferred_keys:
            if key not in metadata:
                continue
            value = metadata[key]
            if value in ("", None, [], {}):
                continue
            parts.append(f"{key}={json.dumps(value, ensure_ascii=False)}")

        if parts:
            return ", ".join(parts)

        compact = json.dumps(metadata, sort_keys=True, ensure_ascii=False)
        if len(compact) <= 240:
            return compact
        return compact[:237] + "..."
