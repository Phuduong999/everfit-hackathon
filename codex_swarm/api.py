from __future__ import annotations

import argparse
from dataclasses import asdict
import json
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlparse

from .agent import CodexAgent
from .cli import default_graph_path
from .context import ConversationContextBuilder, ConversationSessionStore
from .graph import RetrievalResult, SwarmVault
from .llm import LocalLLMClient, LocalLLMConfig


class CodexSwarmService:
    def __init__(
        self,
        graph_path: str | Path,
        session_store_path: str | Path = "data/session_memory.sqlite",
    ) -> None:
        self.graph_path = Path(graph_path)
        if not self.graph_path.exists():
            raise FileNotFoundError(
                f"Graph file not found: {self.graph_path}. "
                "Run `python3 -m codex_swarm.help_center --output data/everfit_help_graph.json` first."
            )
        self.vault = SwarmVault.from_file(self.graph_path)
        self.llm = LocalLLMClient(LocalLLMConfig.from_env())
        self.agent = CodexAgent(vault=self.vault, llm=self.llm)
        self.session_store = ConversationSessionStore(db_path=session_store_path)
        self.context_builder = ConversationContextBuilder(self.llm)

    def health(self) -> dict[str, Any]:
        return {
            "ok": True,
            "service": "codex-swarm-api",
            "graph_path": str(self.graph_path),
            "node_count": len(self.vault.nodes),
            "edge_count": len(self.vault.edges),
            "model": self.llm.config.model,
            "llm_base_url": self.llm.config.base_url,
            "active_session_count": self.session_store.active_session_count(),
            "session_store_path": str(self.session_store.db_path),
        }

    def retrieve(
        self,
        query: str,
        top_k: int = 4,
        hops: int = 1,
        include_context: bool = True,
        include_prompt: bool = False,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        built_context = self.context_builder.build(
            current_query=query,
            turns=self.session_store.snapshot(session_id),
            session_id=session_id,
        )
        retrieval, prompt = self.agent.build_prompt(
            query,
            top_k=top_k,
            hops=hops,
            built_context=built_context,
        )
        payload: dict[str, Any] = {
            "ok": True,
            "query": query,
            "session_id": session_id,
            "top_k": top_k,
            "hops": hops,
            "sources": [asdict(source) for source in retrieval.sources],
            "retrieval": self._serialize_retrieval(retrieval, include_context=include_context),
            "context_builder": built_context.to_payload(),
        }
        if include_prompt:
            payload["prompt"] = prompt
        return payload

    def ask(
        self,
        query: str,
        top_k: int = 4,
        hops: int = 1,
        include_context: bool = False,
        include_prompt: bool = False,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        built_context = self.context_builder.build(
            current_query=query,
            turns=self.session_store.snapshot(session_id),
            session_id=session_id,
        )
        reply = self.agent.answer(
            query,
            top_k=top_k,
            hops=hops,
            built_context=built_context,
        )
        self.session_store.append_turn(session_id, "user", query)
        self.session_store.append_turn(session_id, "assistant", reply.answer)
        payload: dict[str, Any] = {
            "ok": True,
            "query": query,
            "session_id": session_id,
            "answer": reply.answer,
            "top_k": top_k,
            "hops": hops,
            "sources": [asdict(source) for source in reply.sources],
            "retrieval": self._serialize_retrieval(reply.retrieval, include_context=include_context),
            "context_builder": built_context.to_payload(),
        }
        if include_prompt:
            payload["prompt"] = reply.prompt
        return payload

    @staticmethod
    def _serialize_retrieval(
        retrieval: RetrievalResult,
        include_context: bool,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "seed_node_ids": [node.id for node in retrieval.seed_nodes],
            "expanded_node_ids": [node.id for node in retrieval.expanded_nodes],
            "edge_count": len(retrieval.related_edges),
        }
        if include_context:
            payload["context"] = retrieval.context
        return payload


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run a local HTTP API for Codex -> SwarmVault -> local Codex API."
    )
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind the API server")
    parser.add_argument("--port", type=int, default=8051, help="Port to bind the API server")
    parser.add_argument(
        "--graph",
        default=default_graph_path(),
        help="Path to the Everfit SwarmVault graph JSON file",
    )
    parser.add_argument(
        "--session-store",
        default="data/session_memory.sqlite",
        help="Path to the persistent SQLite session memory store",
    )
    return parser


class APIHandler(BaseHTTPRequestHandler):
    service: CodexSwarmService

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._send_default_headers("application/json")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self._write_json(200, APIHandler.service.health())
            return

        if parsed.path == "/v1/retrieve":
            params = parse_qs(parsed.query)
            query = (params.get("query") or [""])[0].strip()
            if not query:
                self._write_error(400, "Missing required query parameter: query")
                return
            top_k = self._parse_int((params.get("top_k") or ["4"])[0], default=4)
            hops = self._parse_int((params.get("hops") or ["1"])[0], default=1)
            include_context = self._parse_bool((params.get("include_context") or ["true"])[0], default=True)
            include_prompt = self._parse_bool((params.get("include_prompt") or ["false"])[0], default=False)
            session_id = self._parse_session_id((params.get("session_id") or [""])[0])
            try:
                payload = APIHandler.service.retrieve(
                    query=query,
                    top_k=top_k,
                    hops=hops,
                    include_context=include_context,
                    include_prompt=include_prompt,
                    session_id=session_id,
                )
            except Exception as exc:
                self._write_error(500, str(exc))
                return
            self._write_json(200, payload)
            return

        self._write_error(404, f"Unknown route: {parsed.path}")

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        body = self._read_json_body()
        if body is None:
            return

        if parsed.path == "/v1/ask":
            self._handle_ask(body)
            return

        if parsed.path == "/v1/retrieve":
            self._handle_retrieve(body)
            return

        self._write_error(404, f"Unknown route: {parsed.path}")

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _handle_ask(self, body: dict[str, Any]) -> None:
        query = str(body.get("query", "")).strip()
        if not query:
            self._write_error(400, "Missing required field: query")
            return

        top_k = self._coerce_int(body.get("top_k", 4), default=4)
        hops = self._coerce_int(body.get("hops", 1), default=1)
        include_context = self._coerce_bool(body.get("include_context", False), default=False)
        include_prompt = self._coerce_bool(body.get("include_prompt", False), default=False)
        session_id = self._parse_session_id(body.get("session_id", ""))
        try:
            payload = APIHandler.service.ask(
                query=query,
                top_k=top_k,
                hops=hops,
                include_context=include_context,
                include_prompt=include_prompt,
                session_id=session_id,
            )
        except Exception as exc:
            self._write_error(500, str(exc))
            return
        self._write_json(200, payload)

    def _handle_retrieve(self, body: dict[str, Any]) -> None:
        query = str(body.get("query", "")).strip()
        if not query:
            self._write_error(400, "Missing required field: query")
            return

        top_k = self._coerce_int(body.get("top_k", 4), default=4)
        hops = self._coerce_int(body.get("hops", 1), default=1)
        include_context = self._coerce_bool(body.get("include_context", True), default=True)
        include_prompt = self._coerce_bool(body.get("include_prompt", False), default=False)
        session_id = self._parse_session_id(body.get("session_id", ""))
        try:
            payload = APIHandler.service.retrieve(
                query=query,
                top_k=top_k,
                hops=hops,
                include_context=include_context,
                include_prompt=include_prompt,
                session_id=session_id,
            )
        except Exception as exc:
            self._write_error(500, str(exc))
            return
        self._write_json(200, payload)

    def _read_json_body(self) -> dict[str, Any] | None:
        content_length = self.headers.get("Content-Length", "0")
        try:
            raw_length = int(content_length)
        except ValueError:
            self._write_error(400, "Invalid Content-Length header")
            return None

        raw_body = self.rfile.read(raw_length) if raw_length > 0 else b"{}"
        try:
            decoded = raw_body.decode("utf-8")
            payload = json.loads(decoded or "{}")
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._write_error(400, "Request body must be valid JSON")
            return None

        if not isinstance(payload, dict):
            self._write_error(400, "Request body must be a JSON object")
            return None
        return payload

    def _write_json(self, status_code: int, payload: dict[str, Any]) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self._send_default_headers("application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _write_error(self, status_code: int, message: str) -> None:
        self._write_json(status_code, {"ok": False, "error": message})

    def _send_default_headers(self, content_type: str) -> None:
        self.send_header("Content-Type", content_type)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

    @staticmethod
    def _parse_int(raw_value: str, default: int) -> int:
        try:
            return int(raw_value)
        except ValueError:
            return default

    @staticmethod
    def _parse_session_id(raw_value: Any) -> str | None:
        if not isinstance(raw_value, str):
            return None
        session_id = raw_value.strip()
        return session_id or None

    @staticmethod
    def _parse_bool(raw_value: str, default: bool) -> bool:
        lowered = raw_value.strip().lower()
        if lowered in {"1", "true", "yes", "on"}:
            return True
        if lowered in {"0", "false", "no", "off"}:
            return False
        return default

    @staticmethod
    def _coerce_int(value: Any, default: int) -> int:
        if isinstance(value, bool):
            return default
        if isinstance(value, int):
            return value
        if isinstance(value, float):
            return int(value)
        if isinstance(value, str):
            return APIHandler._parse_int(value, default=default)
        return default

    @staticmethod
    def _coerce_bool(value: Any, default: bool) -> bool:
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            return APIHandler._parse_bool(value, default=default)
        return default


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    APIHandler.service = CodexSwarmService(
        graph_path=args.graph,
        session_store_path=args.session_store,
    )
    server = ThreadingHTTPServer((args.host, args.port), APIHandler)
    print(
        f"Serving Codex Swarm API on http://{args.host}:{args.port} "
        f"using graph {args.graph} and session store {args.session_store}"
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
