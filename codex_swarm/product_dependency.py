from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import re
from typing import Any


BILLING_SOURCE_TYPES = {"pricing", "billing_article", "internal_entitlement"}
STOPWORDS = {
    "and",
    "everfit",
    "for",
    "how",
    "need",
    "needs",
    "the",
    "what",
    "with",
}


@dataclass(frozen=True)
class ProductGraphNode:
    id: str
    label: str
    kind: str
    summary: str
    content: str = ""
    metadata: dict[str, Any] | None = None


@dataclass(frozen=True)
class ProductGraphEdge:
    source: str
    target: str
    relation: str
    summary: str = ""


class ProductDependencyGraph:
    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        payload = json.loads(self.path.read_text(encoding="utf-8"))
        self.nodes = [
            ProductGraphNode(
                id=str(node.get("id", "")),
                label=str(node.get("label", "")),
                kind=str(node.get("kind", "")),
                summary=str(node.get("summary", "")),
                content=str(node.get("content", "")),
                metadata=node.get("metadata") if isinstance(node.get("metadata"), dict) else {},
            )
            for node in payload.get("nodes", [])
            if isinstance(node, dict)
        ]
        self.edges = [
            ProductGraphEdge(
                source=str(edge.get("source", "")),
                target=str(edge.get("target", "")),
                relation=str(edge.get("relation", "")),
                summary=str(edge.get("summary", "")),
            )
            for edge in payload.get("edges", [])
            if isinstance(edge, dict)
        ]
        self.nodes_by_id = {node.id: node for node in self.nodes}

    def query(self, query: str, limit: int = 8) -> dict[str, Any]:
        terms = self._query_terms(query)
        evidence_facts = self._top_by_kind("evidence_fact", terms, limit=limit)
        source_documents = self._source_docs_for_facts(evidence_facts)
        selected = [
            *self._top_by_kind("feature", terms, limit=limit),
            *self._top_by_kind("entitlement", terms, limit=limit),
            *self._top_by_kind("limit", terms, limit=limit),
            *self._top_by_kind("permission", terms, limit=limit),
            *evidence_facts,
            *source_documents,
        ]
        return {
            "query": query,
            "features": [self._node_payload(node) for node in selected if node.kind == "feature"],
            "entitlements": [self._node_payload(node) for node in selected if node.kind == "entitlement"],
            "limits": [self._node_payload(node) for node in selected if node.kind == "limit"],
            "permissions": [self._node_payload(node) for node in selected if node.kind == "permission"],
            "evidence_facts": [self._node_payload(node) for node in evidence_facts],
            "source_documents": [self._node_payload(node) for node in source_documents],
            "related_edges": [
                self._edge_payload(edge)
                for edge in self._related_edges(selected)
            ],
        }

    def check_billing_evidence(
        self,
        question: str,
        feature_id: str | None = None,
        limit: int = 16,
    ) -> dict[str, Any]:
        query = " ".join(
            part
            for part in [
                question,
                feature_id or "",
                "pricing billing add-on package limit quota",
            ]
            if part
        )
        search = self.query(query, limit=limit)
        candidate_facts = [
            self.nodes_by_id[item["id"]]
            for item in search["evidence_facts"]
            if item["id"] in self.nodes_by_id
        ]
        claims = [
            fact
            for fact in candidate_facts
            if self._is_billing_fact(fact)
            and self._feature_matches(fact, feature_id)
        ]
        billing_source_ids = {
            str((claim.metadata or {}).get("source_doc_id", ""))
            for claim in claims
            if str((claim.metadata or {}).get("source_doc_id", ""))
        }
        billing_sources = [
            node
            for node in self.nodes
            if node.id in billing_source_ids
            and str((node.metadata or {}).get("source_type", "")) in BILLING_SOURCE_TYPES
        ]
        review_required = any(
            (claim.metadata or {}).get("review_status") == "needs_review"
            for claim in claims
        )
        if not claims:
            status = "missing"
            reason = (
                "No pricing, billing-article, or internal entitlement evidence matched "
                "the billing/package/limit question."
            )
        else:
            status = "weak" if review_required else "sufficient"
            reason = (
                "Billing evidence was found, but at least one claim still needs review."
                if review_required
                else "Billing evidence was found from an accepted entitlement source."
            )
        return {
            "status": status,
            "query": question,
            "claims": [self._node_payload(node) for node in claims],
            "billing_sources": [self._node_payload(node) for node in billing_sources],
            "review_required": review_required,
            "reason": reason,
        }

    def _feature_matches(self, fact: ProductGraphNode, feature_id: str | None) -> bool:
        if not feature_id:
            return True
        if fact.id == feature_id:
            return True
        return any(
            edge.source == feature_id
            and edge.target == fact.id
            and edge.relation in {"has_billing_fact", "has_dependency_fact"}
            for edge in self.edges
        )

    def _is_billing_fact(self, fact: ProductGraphNode) -> bool:
        metadata = fact.metadata or {}
        fact_type = str(metadata.get("fact_type", ""))
        source_type = str(metadata.get("source_type", ""))
        source_doc_id = str(metadata.get("source_doc_id", ""))
        source_node = self.nodes_by_id.get(source_doc_id)
        source_node_type = str((source_node.metadata or {}).get("source_type", "")) if source_node else ""
        return fact_type in {"billing", "limit"} and (
            source_type in BILLING_SOURCE_TYPES
            or source_node_type in BILLING_SOURCE_TYPES
        )

    def _top_by_kind(self, kind: str, terms: list[str], limit: int) -> list[ProductGraphNode]:
        scored = [
            (self._score_node(node, terms), node.label.lower(), node)
            for node in self.nodes
            if node.kind == kind
        ]
        return [
            node
            for score, _, node in sorted(scored, key=lambda item: (-item[0], item[1]))
            if score > 0
        ][:limit]

    def _score_node(self, node: ProductGraphNode, terms: list[str]) -> int:
        text = self._node_text(node)
        score = 0
        for term in terms:
            if term not in text:
                continue
            score += 8 if term in node.label.lower() else 2
        metadata = node.metadata or {}
        source_type = str(metadata.get("source_type", ""))
        fact_type = str(metadata.get("fact_type", ""))
        if source_type in BILLING_SOURCE_TYPES:
            score += 6
        if fact_type in {"billing", "limit"}:
            score += 5
        if metadata.get("seeded") is True:
            score += 3
        if node.kind in {"feature", "entitlement"}:
            score += 1
        return score

    def _source_docs_for_facts(self, facts: list[ProductGraphNode]) -> list[ProductGraphNode]:
        source_ids = {
            str((fact.metadata or {}).get("source_doc_id", ""))
            for fact in facts
            if str((fact.metadata or {}).get("source_doc_id", ""))
        }
        return [node for node in self.nodes if node.id in source_ids]

    def _related_edges(self, nodes: list[ProductGraphNode]) -> list[ProductGraphEdge]:
        node_ids = {node.id for node in nodes}
        return [
            edge
            for edge in self.edges
            if edge.source in node_ids or edge.target in node_ids
        ][:80]

    @staticmethod
    def _query_terms(query: str) -> list[str]:
        normalized = re.sub(r"[^a-zA-Z0-9]+", " ", query.lower())
        return [
            term
            for term in normalized.split()
            if len(term) > 2 and term not in STOPWORDS
        ]

    @staticmethod
    def _node_text(node: ProductGraphNode) -> str:
        return " ".join(
            [
                node.label,
                node.kind,
                node.summary,
                node.content,
                json.dumps(node.metadata or {}, ensure_ascii=False, sort_keys=True),
            ]
        ).lower()

    @staticmethod
    def _node_payload(node: ProductGraphNode) -> dict[str, Any]:
        return {
            "id": node.id,
            "label": node.label,
            "kind": node.kind,
            "summary": node.summary,
            "content": node.content,
            "metadata": node.metadata or {},
        }

    @staticmethod
    def _edge_payload(edge: ProductGraphEdge) -> dict[str, str]:
        return {
            "source": edge.source,
            "target": edge.target,
            "relation": edge.relation,
            "summary": edge.summary,
        }
