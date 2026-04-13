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
    sandbox: str = "read-only"
    reasoning_effort: str = "low"
    ephemeral: bool = True
    timeout_seconds: int = 60

    @classmethod
    def from_env(cls) -> "LocalLLMConfig":
        return cls(
            base_url=os.getenv("LOCAL_LLM_BASE_URL", "http://127.0.0.1:8789/v1"),
            model=os.getenv("LOCAL_LLM_MODEL", "gpt-5-codex-mini"),
            cwd=os.getenv("LOCAL_LLM_CWD", str(Path.cwd())),
            sandbox=os.getenv("LOCAL_LLM_SANDBOX", "read-only"),
            reasoning_effort=os.getenv("LOCAL_LLM_REASONING_EFFORT", "low"),
            ephemeral=os.getenv("LOCAL_LLM_EPHEMERAL", "true").lower() != "false",
            timeout_seconds=int(os.getenv("LOCAL_LLM_TIMEOUT", "60")),
        )


class LocalLLMClient:
    """Thin client for OpenAI-compatible chat completion endpoints."""

    def __init__(self, config: LocalLLMConfig) -> None:
        self.config = config

    def chat(self, messages: list[dict[str, str]], temperature: float = 0.2) -> str:
        url = f"{self.config.base_url.rstrip('/')}/chat/completions"
        payload = {
            "cwd": self.config.cwd,
            "model": self.config.model,
            "sandbox": self.config.sandbox,
            "reasoning_effort": self.config.reasoning_effort,
            "timeout_ms": self.config.timeout_seconds * 1000,
            "ephemeral": self.config.ephemeral,
            "messages": messages,
            "temperature": temperature,
        }
        raw_response = self._post_json(url, payload)
        return self._extract_content(raw_response)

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
