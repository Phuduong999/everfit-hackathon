from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path
from typing import Any
from urllib import error, request


@dataclass(frozen=True)
class LocalLLMConfig:
    base_url: str
    model: str
    cwd: str
    planner_model: str = ""
    answer_model: str = ""
    sandbox: str = "read-only"
    reasoning_effort: str = "low"
    ephemeral: bool = True
    timeout_seconds: int = 60

    @classmethod
    def from_env(cls) -> "LocalLLMConfig":
        return cls(
            base_url=os.getenv("LOCAL_LLM_BASE_URL", "http://127.0.0.1:8789/v1"),
            model=os.getenv("LOCAL_LLM_MODEL", "gpt-5.4-mini"),
            cwd=os.getenv("LOCAL_LLM_CWD", str(Path.cwd())),
            planner_model=os.getenv("LOCAL_LLM_PLANNER_MODEL", "gpt-5.4-mini"),
            answer_model=os.getenv("LOCAL_LLM_ANSWER_MODEL", "gpt-5.4-mini"),
            sandbox=os.getenv("LOCAL_LLM_SANDBOX", "read-only"),
            reasoning_effort=os.getenv("LOCAL_LLM_REASONING_EFFORT", "low"),
            ephemeral=os.getenv("LOCAL_LLM_EPHEMERAL", "true").lower() != "false",
            timeout_seconds=int(os.getenv("LOCAL_LLM_TIMEOUT", "60")),
        )


class LocalLLMClient:
    """Thin client for OpenAI-compatible chat completion endpoints."""

    def __init__(self, config: LocalLLMConfig) -> None:
        self.config = config

    def chat(
        self,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        thread_id: str | None = None,
        ephemeral: bool | None = None,
        context: dict[str, Any] | None = None,
        reasoning_effort: str | None = None,
        sandbox: str | None = None,
        model: str | None = None,
    ) -> str:
        raw_response = self.chat_payload(
            messages=messages,
            temperature=temperature,
            thread_id=thread_id,
            ephemeral=ephemeral,
            context=context,
            reasoning_effort=reasoning_effort,
            sandbox=sandbox,
            model=model,
        )
        return self._extract_content(raw_response)

    def chat_payload(
        self,
        messages: list[dict[str, str]],
        temperature: float = 0.2,
        thread_id: str | None = None,
        ephemeral: bool | None = None,
        context: dict[str, Any] | None = None,
        reasoning_effort: str | None = None,
        sandbox: str | None = None,
        model: str | None = None,
    ) -> dict[str, Any]:
        url = f"{self.config.base_url.rstrip('/')}/chat/completions"
        payload = {
            "cwd": self.config.cwd,
            "model": model or self.config.model,
            "sandbox": sandbox or self.config.sandbox,
            "reasoning_effort": reasoning_effort or self.config.reasoning_effort,
            "timeout_ms": self.config.timeout_seconds * 1000,
            "ephemeral": self.config.ephemeral if ephemeral is None else ephemeral,
            "messages": messages,
            "temperature": temperature,
        }
        if thread_id:
            payload["thread_id"] = thread_id
        if context:
            payload["context"] = context
        return self._post_json(url, payload)

    def planner(
        self,
        messages: list[dict[str, str]],
        thread_id: str,
        context: dict[str, Any] | None = None,
        ephemeral: bool = False,
        reasoning_effort: str | None = "low",
        sandbox: str | None = "read-only",
        model: str | None = None,
    ) -> dict[str, Any]:
        payload = {
            "cwd": self.config.cwd,
            "model": model or self.config.model,
            "sandbox": sandbox or self.config.sandbox,
            "reasoning_effort": reasoning_effort or self.config.reasoning_effort,
            "timeout_ms": self.config.timeout_seconds * 1000,
            "ephemeral": ephemeral,
            "thread_id": thread_id,
            "messages": messages,
        }
        if context:
            payload["context"] = context
        return self._post_json(f"{self._api_root()}/planner", payload)

    def thread(self, thread_id: str, summary_only: bool = False) -> dict[str, Any]:
        suffix = "?summary_only=true" if summary_only else ""
        return self._get_json(f"{self._api_root()}/threads/{thread_id}{suffix}")

    def _api_root(self) -> str:
        base_url = self.config.base_url.rstrip("/")
        if base_url.endswith("/v1"):
            return base_url[:-3]
        return base_url

    def _post_json(self, url: str, payload: dict[str, Any]) -> dict[str, Any]:
        headers = {"Content-Type": "application/json"}
        http_request = request.Request(
            url=url,
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        try:
            with request.urlopen(http_request, timeout=self.config.timeout_seconds) as response:
                return json.loads(response.read().decode("utf-8"))
        except TimeoutError as exc:
            raise RuntimeError(
                f"Local LLM request timed out after {self.config.timeout_seconds}s at {url}"
            ) from exc
        except error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(
                f"Local LLM request failed with HTTP {exc.code}: {detail}"
            ) from exc
        except error.URLError as exc:
            raise RuntimeError(
                f"Unable to reach local LLM at {url}: {exc.reason}"
            ) from exc

    def _get_json(self, url: str) -> dict[str, Any]:
        try:
            with request.urlopen(url, timeout=self.config.timeout_seconds) as response:
                return json.loads(response.read().decode("utf-8"))
        except TimeoutError as exc:
            raise RuntimeError(
                f"Local LLM request timed out after {self.config.timeout_seconds}s at {url}"
            ) from exc
        except error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(
                f"Local LLM request failed with HTTP {exc.code}: {detail}"
            ) from exc
        except error.URLError as exc:
            raise RuntimeError(
                f"Unable to reach local LLM at {url}: {exc.reason}"
            ) from exc

    @staticmethod
    def _extract_content(payload: dict[str, Any]) -> str:
        choices = payload.get("choices")
        if not isinstance(choices, list) or not choices:
            raise RuntimeError(f"Unexpected LLM response shape: {payload}")

        message = choices[0].get("message")
        if not isinstance(message, dict):
            raise RuntimeError(f"Missing message in LLM response: {payload}")

        content = message.get("content")
        if not isinstance(content, str):
            raise RuntimeError(f"Missing content in LLM response: {payload}")

        return content.strip()
