from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Iterable

from .context import BuiltContext
from .graph import Edge, Node, RetrievalResult, SourceReference, SwarmVault
from .llm import LocalLLMClient


SYSTEM_PROMPT = """You are an Everfit product Q&A assistant, not a general-purpose assistant.
Use the provided SwarmVault context as the only grounded memory.
Answer only questions that are supported by the Everfit help-center/product corpus.
If the question is unrelated to Everfit product/support topics, or the context does not support an answer, say that you do not know based on the available Everfit help-center context and that the request is outside the supported product Q&A scope.
Do not answer from general world knowledge.
When the prompt provides source references like [S1], cite supported factual claims with those source ids.

Format your answer using MARKDOWN.

Use this exact format:

# Guidance

## Explanation
...

## Steps
1. ...
2. ...

## Sources
- [S1] ...
- [S2] ...

Rules:
- ALWAYS use '#' for headings
- DO NOT write headings inline (like "Guidance - ...")
- Each heading must be on its own line
- Always include ## Sources at the end
- Keep citations inline in Explanation/Steps when relevant"""


@dataclass(frozen=True)
class AgentReply:
    answer: str
    retrieval: RetrievalResult
    prompt: str
    sources: list[SourceReference]
    built_context: BuiltContext | None = None
    evidence_gate: "EvidenceGateResult | None" = None


@dataclass(frozen=True)
class EvidenceGateResult:
    status: str
    reason: str
    source_count: int
    seed_node_count: int

    def to_payload(self) -> dict[str, int | str]:
        return {
            "status": self.status,
            "reason": self.reason,
            "source_count": self.source_count,
            "seed_node_count": self.seed_node_count,
        }


class CodexAgent:
    _unsupported_citation_pattern = re.compile(r"cite.*?")
    _source_citation_pattern = re.compile(r"\[S\d+\]")
    _out_of_scope_pattern = re.compile(
        r"(outside the supported product q&a scope|outside the supported everfit product/help-center scope|"
        r"outside the supported product scope|do not know from the available everfit help-center context|"
        r"don't know based on the available everfit help-center context|no relevant everfit help-center nodes)",
        re.IGNORECASE,
    )
    _billing_query_pattern = re.compile(
        r"\b("
        r"add-?on|billing|charge|cost|entitlement|limit|package|payment|plan|pricing|"
        r"quota|seat|slot|subscription|tier|trial|usage"
        r")\b",
        re.IGNORECASE,
    )
    _billing_evidence_source_types = {"pricing", "billing_article", "internal_entitlement"}

    def __init__(
        self,
        vault: SwarmVault,
        llm: LocalLLMClient,
        product_vault: SwarmVault | None = None,
    ) -> None:
        self.vault = vault
        self.llm = llm
        self.product_vault = product_vault

    def build_prompt(
        self,
        user_request: str,
        top_k: int = 4,
        hops: int = 1,
        built_context: BuiltContext | None = None,
    ) -> tuple[RetrievalResult, str]:
        retrieval = self._retrieve_evidence(
            user_request=user_request,
            top_k=top_k,
            hops=hops,
            built_context=built_context,
        )
        requires_billing_evidence = self._requires_billing_evidence(user_request, built_context)
        evidence_gate = self.evaluate_evidence(
            retrieval,
            requires_billing_evidence=requires_billing_evidence,
        )
        source_lines = self._format_sources(retrieval.sources)
        common_instruction = (
            "If a proposed component, feature, or claim is absent from the graph, call that out directly. "
            "When a source supports a factual statement, cite it inline using [S#]. "
            "Prefer the standalone retrieval query for grounding, but answer the current user wording. "
            "If the evidence spans multiple conditions, answer by cases instead of collapsing everything into one hard rule. "
            "If the evidence mentions package purchases, client seats, slots being full, or Waiting Activation, lead with that package/seat constraint before mentioning any scale example. "
            "Do not present examples like 100 or 1000 clients as the primary answer when package or seat constraints are part of the evidence. "
            "For pricing, package, billing, plan, add-on, quota, or limit questions, answer only when pricing, billing, or entitlement evidence is present. "
            "You must follow this exact markdown structure: '# Guidance', then '## Explanation', then '## Steps', then '## Sources'. "
            "Do not use inline headings. Put every heading on its own line. In ## Sources, list the sources you used as bullet items."
        )
        prompt_sections = []
        if built_context is not None:
            prompt_sections.extend(
                [
                    "Conversation context:",
                    built_context.format_for_prompt(),
                ]
            )
        prompt_sections.extend(
            [
                "SwarmVault context:",
                retrieval.context,
                "Available sources:",
                source_lines,
                f"Evidence gate: {evidence_gate.status} - {evidence_gate.reason}",
                (
                    "Instruction: Relevant Everfit help-center sources were retrieved for this request. "
                    "Answer using the closest supported workflow or feature described by those sources, even if the user's wording does not exactly match the article title. "
                    "Prefer the best matching source and state that it is the closest documented path when needed. "
                    "Do not refuse just because the exact phrase from the user is not present, as long as the retrieved sources clearly cover the workflow. "
                    "Do not answer from general knowledge or make unsupported guesses beyond the retrieved Everfit context. "
                    + common_instruction
                )
                if evidence_gate.status in {"sufficient", "weak_but_close"}
                else
                "Instruction: Answer the current user request only if it is supported by the Everfit help-center graph context. "
                "If the graph context is missing, irrelevant, or outside Everfit product/help-center scope, say that you do not know from the available Everfit context and that the question is outside the supported product Q&A scope. "
                "Do not answer from general knowledge or make educated guesses. "
                + common_instruction,
                f"Current user request: {user_request}",
            ]
        )
        prompt = "\n\n".join(prompt_sections)
        return retrieval, prompt

    def answer(
        self,
        user_request: str,
        top_k: int = 4,
        hops: int = 1,
        built_context: BuiltContext | None = None,
    ) -> AgentReply:
        retrieval, prompt = self.build_prompt(
            user_request,
            top_k=top_k,
            hops=hops,
            built_context=built_context,
        )
        requires_billing_evidence = self._requires_billing_evidence(user_request, built_context)
        evidence_gate = self.evaluate_evidence(
            retrieval,
            requires_billing_evidence=requires_billing_evidence,
        )
        thread_id = built_context.session_id if built_context is not None else None
        answer_request = (
            self._format_thread_answer_request(user_request, retrieval, evidence_gate, built_context)
            if thread_id
            else prompt
        )
        answer = self.llm.chat(
            [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": answer_request},
            ],
            thread_id=thread_id,
            ephemeral=False if thread_id else None,
            context=self._format_llm_context(retrieval, evidence_gate, built_context),
            reasoning_effort="medium",
            model=self.llm.config.answer_model or None,
        )
        out_of_scope = (
            evidence_gate.status == "unsupported"
            or self._is_out_of_scope_answer(answer)
        )
        normalized_answer = self._normalize_answer(
            answer,
            [] if out_of_scope else retrieval.sources,
        )
        return AgentReply(
            answer=normalized_answer,
            retrieval=retrieval,
            prompt=prompt,
            sources=[] if out_of_scope else retrieval.sources,
            built_context=built_context,
            evidence_gate=evidence_gate,
        )

    @staticmethod
    def evaluate_evidence(
        retrieval: RetrievalResult,
        requires_billing_evidence: bool = False,
    ) -> EvidenceGateResult:
        source_count = len(retrieval.sources)
        seed_node_count = len(retrieval.seed_nodes)
        if requires_billing_evidence and not CodexAgent._has_billing_evidence(retrieval):
            return EvidenceGateResult(
                status="unsupported",
                reason=(
                    "Pricing, package, billing, add-on, quota, or limit questions require "
                    "pricing/billing/entitlement evidence, but no matching entitlement source was retrieved."
                ),
                source_count=source_count,
                seed_node_count=seed_node_count,
            )
        if seed_node_count > 0 and source_count > 0:
            return EvidenceGateResult(
                status="sufficient",
                reason="Seed nodes and source URLs matched the Everfit help graph.",
                source_count=source_count,
                seed_node_count=seed_node_count,
            )
        if retrieval.expanded_nodes or source_count > 0:
            return EvidenceGateResult(
                status="weak_but_close",
                reason="Some related graph evidence matched, but source grounding is incomplete.",
                source_count=source_count,
                seed_node_count=seed_node_count,
            )
        return EvidenceGateResult(
            status="unsupported",
            reason="No relevant Everfit help-center graph nodes matched this request.",
            source_count=source_count,
            seed_node_count=seed_node_count,
        )

    @staticmethod
    def _format_sources(sources: list[SourceReference]) -> str:
        if not sources:
            return "- No source URLs were found in the retrieved context."
        return "\n".join(
            f"- [{source.source_id}] {source.title} ({source.kind}): {source.url}"
            for source in sources
        )

    def _retrieve_evidence(
        self,
        user_request: str,
        top_k: int,
        hops: int,
        built_context: BuiltContext | None,
    ) -> RetrievalResult:
        queries = self._retrieval_queries(user_request, built_context)
        results = [
            self.vault.retrieve(query, top_k=top_k, hops=hops)
            for query in queries
        ]
        if self.product_vault is not None and self._requires_billing_evidence(user_request, built_context):
            results.extend(
                self.product_vault.retrieve(query, top_k=top_k, hops=hops)
                for query in self._product_dependency_queries(user_request, queries)
            )
        if len(results) == 1:
            return results[0]
        return self._merge_retrieval_results(
            original_query=user_request,
            queries=[
                *queries,
                *(
                    self._product_dependency_queries(user_request, queries)
                    if self.product_vault is not None and self._requires_billing_evidence(user_request, built_context)
                    else []
                ),
            ],
            results=results,
        )

    @classmethod
    def _requires_billing_evidence(
        cls,
        user_request: str,
        built_context: BuiltContext | None,
    ) -> bool:
        candidates = [user_request]
        if built_context is not None:
            candidates.extend(
                [
                    built_context.standalone_query,
                    built_context.planner_user_intent,
                    built_context.resolved_topic,
                    *built_context.retrieval_facets,
                ]
            )
        return any(cls._billing_query_pattern.search(candidate or "") for candidate in candidates)

    @staticmethod
    def _product_dependency_queries(
        user_request: str,
        retrieval_queries: list[str],
    ) -> list[str]:
        lowered_request = user_request.lower()
        billing_terms = "pricing billing add-on entitlement limit quota"
        if "autoflow" in lowered_request or "automation" in lowered_request:
            billing_terms = "autoflow automation pricing billing add-on usage clients"
        elif "zapier" in lowered_request:
            billing_terms = "zapier integration pricing task limit billing tier"
        elif "sequence" in lowered_request:
            billing_terms = "sequences payment package add-on limit entitlement"
        elif "payment" in lowered_request or "package" in lowered_request:
            billing_terms = "payments packages pricing billing add-on entitlement"
        queries = [
            f"{query} {billing_terms}"
            for query in retrieval_queries
        ]
        deduped: list[str] = []
        seen: set[str] = set()
        for query in queries:
            normalized = query.casefold()
            if normalized in seen:
                continue
            seen.add(normalized)
            deduped.append(query)
        return deduped

    @classmethod
    def _has_billing_evidence(cls, retrieval: RetrievalResult) -> bool:
        for node in [*retrieval.seed_nodes, *retrieval.expanded_nodes]:
            source_type = str(node.metadata.get("source_type", ""))
            fact_type = str(node.metadata.get("fact_type", ""))
            if source_type in cls._billing_evidence_source_types:
                return True
            if fact_type in {"billing", "limit"} and source_type in cls._billing_evidence_source_types:
                return True
        for source in retrieval.sources:
            if any(marker in source.url for marker in ["/pricing", "payment-packages", "automation-pricing", "zapier-integration-pricing"]):
                return True
        return False

    @staticmethod
    def _retrieval_queries(
        user_request: str,
        built_context: BuiltContext | None,
    ) -> list[str]:
        primary_query = (
            built_context.standalone_query if built_context is not None else user_request
        ).strip()
        queries: list[str] = [primary_query or user_request.strip()]
        if built_context is None:
            return queries

        if built_context.planner_user_intent:
            queries.append(built_context.planner_user_intent.strip())
        for raw_facet in built_context.retrieval_facets:
            facet = " ".join(raw_facet.split()).strip()
            if not facet:
                continue
            queries.append(facet)

        deduped: list[str] = []
        seen: set[str] = set()
        for query in queries:
            normalized = query.casefold()
            if normalized in seen:
                continue
            seen.add(normalized)
            deduped.append(query)
        return deduped

    def _merge_retrieval_results(
        self,
        original_query: str,
        queries: list[str],
        results: list[RetrievalResult],
    ) -> RetrievalResult:
        seed_nodes = self._unique_nodes(
            node
            for result in results
            for node in result.seed_nodes
        )
        expanded_nodes = self._unique_nodes(
            node
            for result in results
            for node in result.expanded_nodes
        )
        related_edges = self._unique_edges(
            edge
            for result in results
            for edge in result.related_edges
        )
        sources = self._merge_sources(results, seed_nodes, expanded_nodes)
        context = self._format_combined_context(
            original_query=original_query,
            queries=queries,
            results=results,
            seed_nodes=seed_nodes,
            expanded_nodes=expanded_nodes,
            related_edges=related_edges,
        )
        return RetrievalResult(
            seed_nodes=seed_nodes,
            expanded_nodes=expanded_nodes,
            related_edges=related_edges,
            context=context,
            sources=sources,
        )

    def _merge_sources(
        self,
        results: list[RetrievalResult],
        seed_nodes: list[Node],
        expanded_nodes: list[Node],
        max_sources: int = 8,
    ) -> list[SourceReference]:
        merged: list[SourceReference] = []
        seen_urls: set[str] = set()
        branch_index = 0
        while len(merged) < max_sources:
            added_in_round = False
            for result in results:
                if branch_index >= len(result.sources):
                    continue
                source = result.sources[branch_index]
                if source.url in seen_urls:
                    continue
                seen_urls.add(source.url)
                merged.append(
                    SourceReference(
                        source_id=f"S{len(merged) + 1}",
                        title=source.title,
                        url=source.url,
                        kind=source.kind,
                        media_assets=source.media_assets,
                    )
                )
                added_in_round = True
                if len(merged) >= max_sources:
                    break
            if not added_in_round:
                break
            branch_index += 1

        fallback_sources = self.vault._collect_sources(
            seed_nodes,
            expanded_nodes,
            max_sources=max_sources * 2,
        )
        for source in fallback_sources:
            if len(merged) >= max_sources:
                break
            if source.url in seen_urls:
                continue
            seen_urls.add(source.url)
            merged.append(
                SourceReference(
                    source_id=f"S{len(merged) + 1}",
                    title=source.title,
                    url=source.url,
                    kind=source.kind,
                    media_assets=source.media_assets,
                )
            )
        return merged

    @staticmethod
    def _unique_nodes(nodes: Iterable[Node]) -> list[Node]:
        unique: list[Node] = []
        seen: set[str] = set()
        for node in nodes:
            if node.id in seen:
                continue
            seen.add(node.id)
            unique.append(node)
        return unique

    @staticmethod
    def _unique_edges(edges: Iterable[Edge]) -> list[Edge]:
        unique: list[Edge] = []
        seen: set[tuple[str, str, str]] = set()
        for edge in edges:
            key = (edge.source, edge.target, edge.relation)
            if key in seen:
                continue
            seen.add(key)
            unique.append(edge)
        return unique

    def _format_combined_context(
        self,
        original_query: str,
        queries: list[str],
        results: list[RetrievalResult],
        seed_nodes: list[Node],
        expanded_nodes: list[Node],
        related_edges: list[Edge],
    ) -> str:
        seed_ids = {node.id for node in seed_nodes}
        lines = [
            f"Query: {original_query}",
            "Retrieval branches:",
        ]
        for index, (query, result) in enumerate(zip(queries, results, strict=False), start=1):
            branch_name = "Primary" if index == 1 else f"Facet {index - 1}"
            seed_titles = ", ".join(node.label for node in result.seed_nodes[:3]) or "No direct hits"
            lines.append(f"- {branch_name}: {query} -> {seed_titles}")

        lines.extend(["", "Relevant nodes:"])
        if expanded_nodes:
            for node in sorted(expanded_nodes, key=lambda item: (item.id not in seed_ids, item.label.lower())):
                prefix = "*" if node.id in seed_ids else "-"
                metadata = self.vault._format_metadata(node.metadata)
                excerpt = self.vault._excerpt(node.content)
                line = f"{prefix} {node.label} [{node.kind}] ({node.id}): {node.summary}"
                if excerpt:
                    line += f" | excerpt: {excerpt}"
                if metadata:
                    line += f" | metadata: {metadata}"
                lines.append(line)
        else:
            lines.append("- No relevant Everfit help-center nodes matched this request.")

        lines.extend(["", "Relevant edges:"])
        if related_edges:
            for edge in sorted(related_edges, key=lambda item: (item.source, item.target, item.relation)):
                summary = f" ({edge.summary})" if edge.summary else ""
                lines.append(f"- {edge.source} --{edge.relation}--> {edge.target}{summary}")
        else:
            lines.append("- No matching edges found")
        return "\n".join(lines)

    @staticmethod
    def _format_llm_context(
        retrieval: RetrievalResult,
        evidence_gate: EvidenceGateResult,
        built_context: BuiltContext | None,
    ) -> dict[str, object]:
        retrieval_query = (
            built_context.standalone_query if built_context is not None else ""
        )
        return {
            "retrieval_query": retrieval_query,
            "retrieval_facets": built_context.retrieval_facets if built_context is not None else [],
            "evidence_gate": evidence_gate.to_payload(),
            "thread_context": built_context.to_payload() if built_context is not None else None,
            "source_references": [
                {
                    "source_id": source.source_id,
                    "title": source.title,
                    "url": source.url,
                    "kind": source.kind,
                    "media_assets": source.media_assets,
                }
                for source in retrieval.sources
            ],
            "sources": [
                {
                    "title": "SwarmVault retrieved Everfit context",
                    "text": retrieval.context,
                }
            ] if retrieval.context else [],
        }

    @staticmethod
    def _format_thread_answer_request(
        user_request: str,
        retrieval: RetrievalResult,
        evidence_gate: EvidenceGateResult,
        built_context: BuiltContext | None,
    ) -> str:
        lines = [
            f"Current user request: {user_request}",
            f"Standalone retrieval query: {built_context.standalone_query if built_context is not None else user_request}",
            f"Evidence gate: {evidence_gate.status} - {evidence_gate.reason}",
            "Use the Everfit evidence supplied in request context. Do not answer from hidden memory if the current evidence is weak or unsupported.",
            "If the evidence gives examples but no official hard limit, say it as examples rather than as an unlimited/no-limit claim.",
            "When the evidence covers conditions or edge cases, answer by cases instead of collapsing everything into one global rule.",
            "Separate scale examples, package or seat dependencies, and client status outcomes if the retrieved evidence points to different cases.",
            "If package purchases, client seats, slots full, or Waiting Activation appear in the evidence, state that package or seat dependency first.",
            "Do not lead with the 100 or 1000 client example when the user is really asking about package-based capacity or slot outcomes.",
            "Cite source ids like [S1] when the evidence supports a factual claim.",
            "Use the exact markdown structure: # Guidance, ## Explanation, ## Steps, ## Sources.",
        ]
        if built_context is not None and built_context.resolved_topic:
            lines.append(f"Planner resolved topic: {built_context.resolved_topic}")
        if built_context is not None and built_context.planner_user_intent:
            lines.append(f"Planner user intent: {built_context.planner_user_intent}")
        if built_context is not None and built_context.retrieval_facets:
            lines.append("Planner retrieval facets:")
            lines.extend(f"- {facet}" for facet in built_context.retrieval_facets)
        if built_context is not None and built_context.retrieval_hints:
            lines.append("Retrieval hints: " + "; ".join(built_context.retrieval_hints))
        if retrieval.sources:
            lines.append("Available source references:")
            lines.extend(
                f"- [{source.source_id}] {source.title} ({source.kind}): {source.url}"
                for source in retrieval.sources
            )
        return "\n".join(lines)

    @classmethod
    def _normalize_answer(cls, answer: str, sources: list[SourceReference]) -> str:
        cleaned = cls._unsupported_citation_pattern.sub("", answer).strip()
        cleaned = cleaned.replace("\r\n", "\n")
        cleaned = re.sub(r"[ \t]+", " ", cleaned)
        cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
        cleaned = "\n".join(line.rstrip() for line in cleaned.split("\n")).strip()

        if cleaned and not cleaned.lstrip().startswith("# Guidance"):
            cleaned = (
                "# Guidance\n\n"
                f"## Explanation\n{cleaned}\n\n"
                "## Steps\n"
                "1. Review the guidance above and apply it to the request.\n\n"
                "## Sources\n"
                "- See cited sources below."
            )

        if "## Sources" not in cleaned:
            cleaned = f"{cleaned}\n\n## Sources\n- See cited sources below."

        if cleaned and not cls._source_citation_pattern.search(cleaned) and sources:
            cleaned = f"{cleaned}\n\n[{sources[0].source_id}]"
        return cleaned

    @classmethod
    def _is_out_of_scope_answer(cls, answer: str) -> bool:
        return bool(cls._out_of_scope_pattern.search(answer))
