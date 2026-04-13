from __future__ import annotations

from dataclasses import dataclass
import re

from .context import BuiltContext
from .graph import RetrievalResult, SourceReference, SwarmVault
from .llm import LocalLLMClient


SYSTEM_PROMPT = """You are Codex, an execution-oriented engineering agent.
Use the provided SwarmVault context as grounded memory.
If the context is incomplete, say what is missing instead of inventing details.
Prefer concrete system design guidance over abstract commentary.
When the prompt provides source references like [S1], cite supported factual claims with those source ids."""


@dataclass(frozen=True)
class AgentReply:
    answer: str
    retrieval: RetrievalResult
    prompt: str
    sources: list[SourceReference]
    built_context: BuiltContext | None = None


class CodexAgent:
    _unsupported_citation_pattern = re.compile(r"cite.*?")
    _source_citation_pattern = re.compile(r"\[S\d+\]")

    def __init__(self, vault: SwarmVault, llm: LocalLLMClient) -> None:
        self.vault = vault
        self.llm = llm

    def build_prompt(
        self,
        user_request: str,
        top_k: int = 4,
        hops: int = 1,
        built_context: BuiltContext | None = None,
    ) -> tuple[RetrievalResult, str]:
        retrieval_query = (
            built_context.standalone_query if built_context is not None else user_request
        )
        retrieval = self.vault.retrieve(retrieval_query, top_k=top_k, hops=hops)
        source_lines = self._format_sources(retrieval.sources)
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
                "Instruction: Answer the current user request directly using the graph context when relevant. "
                "If a proposed component or dependency is absent from the graph, call that out. "
                "When a source supports a factual statement, cite it inline using [S#]. "
                "Prefer the standalone retrieval query for grounding, but answer the current user wording.",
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
        answer = self.llm.chat(
            [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ]
        )
        normalized_answer = self._normalize_answer(answer, retrieval.sources)
        return AgentReply(
            answer=normalized_answer,
            retrieval=retrieval,
            prompt=prompt,
            sources=retrieval.sources,
            built_context=built_context,
        )

    @staticmethod
    def _format_sources(sources: list[SourceReference]) -> str:
        if not sources:
            return "- No source URLs were found in the retrieved context."
        return "\n".join(
            f"- [{source.source_id}] {source.title} ({source.kind}): {source.url}"
            for source in sources
        )

    @classmethod
    def _normalize_answer(cls, answer: str, sources: list[SourceReference]) -> str:
        cleaned = cls._unsupported_citation_pattern.sub("", answer).strip()
        cleaned = re.sub(r"\s{2,}", " ", cleaned)
        if cleaned and not cls._source_citation_pattern.search(cleaned) and sources:
            cleaned = f"{cleaned} [{sources[0].source_id}]"
        return cleaned
