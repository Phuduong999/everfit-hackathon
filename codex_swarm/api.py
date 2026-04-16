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
from .product_dependency import ProductDependencyGraph


class CodexSwarmService:
    def __init__(
        self,
        graph_path: str | Path,
        product_graph_path: str | Path = "data/everfit_product_graph.json",
        session_store_path: str | Path = "data/session_memory.sqlite",
    ) -> None:
        self.graph_path = Path(graph_path)
        if not self.graph_path.exists():
            raise FileNotFoundError(
                f"Graph file not found: {self.graph_path}. "
                "Run `python3 -m codex_swarm.help_center --output data/everfit_help_graph.json` first."
            )
        self.product_graph_path = Path(product_graph_path)
        self.vault = SwarmVault.from_file(self.graph_path)
        self.product_vault = (
            SwarmVault.from_file(self.product_graph_path)
            if self.product_graph_path.exists()
            else None
        )
        self.product_graph = (
            ProductDependencyGraph(self.product_graph_path)
            if self.product_graph_path.exists()
            else None
        )
        self.llm = LocalLLMClient(LocalLLMConfig.from_env())
        self.agent = CodexAgent(
            vault=self.vault,
            llm=self.llm,
            product_vault=self.product_vault,
        )
        self.session_store = ConversationSessionStore(db_path=session_store_path)
        self.context_builder = ConversationContextBuilder(self.llm)

    def health(self) -> dict[str, Any]:
        return {
            "ok": True,
            "service": "codex-swarm-api",
            "graph_path": str(self.graph_path),
            "product_graph_path": str(self.product_graph_path) if self.product_vault is not None else None,
            "node_count": len(self.vault.nodes),
            "edge_count": len(self.vault.edges),
            "product_node_count": len(self.product_vault.nodes) if self.product_vault is not None else 0,
            "product_edge_count": len(self.product_vault.edges) if self.product_vault is not None else 0,
            "model": self.llm.config.model,
            "planner_model": self.llm.config.planner_model or self.llm.config.model,
            "answer_model": self.llm.config.answer_model or self.llm.config.model,
            "llm_base_url": self.llm.config.base_url,
            "active_session_count": self.session_store.active_session_count(),
            "session_store_path": str(self.session_store.db_path),
        }

    def query_product_graph(self, query: str, limit: int = 8) -> dict[str, Any]:
        if self.product_graph is None:
            return {
                "ok": False,
                "error": "Product dependency graph is not loaded.",
            }
        return {
            "ok": True,
            **self.product_graph.query(query=query, limit=limit),
        }

    def check_billing_evidence(
        self,
        question: str,
        feature_id: str | None = None,
        limit: int = 16,
    ) -> dict[str, Any]:
        if self.product_graph is None:
            return {
                "ok": False,
                "error": "Product dependency graph is not loaded.",
            }
        return {
            "ok": True,
            **self.product_graph.check_billing_evidence(
                question=question,
                feature_id=feature_id,
                limit=limit,
            ),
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
        evidence_gate = self.agent.evaluate_evidence(retrieval)
        billing_evidence = self._billing_evidence_for_query(query)
        payload: dict[str, Any] = {
            "ok": True,
            "query": query,
            "session_id": session_id,
            "top_k": top_k,
            "hops": hops,
            "sources": [asdict(source) for source in retrieval.sources],
            "retrieval": self._serialize_retrieval(retrieval, include_context=include_context),
            "context_builder": built_context.to_payload(),
            "evidence_gate": evidence_gate.to_payload(),
            "billing_evidence": billing_evidence,
            "codex_thread": self._thread_debug(session_id),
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
        billing_evidence = self._billing_evidence_for_query(query)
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
            "evidence_gate": reply.evidence_gate.to_payload() if reply.evidence_gate else None,
            "billing_evidence": billing_evidence,
            "codex_thread": self._thread_debug(session_id),
        }
        if include_prompt:
            payload["prompt"] = reply.prompt
        return payload

    def _billing_evidence_for_query(self, query: str) -> dict[str, Any] | None:
        if self.product_graph is None:
            return None
        if not CodexAgent._billing_query_pattern.search(query):
            return None
        return self.check_billing_evidence(question=query)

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

    def _thread_debug(self, session_id: str | None) -> dict[str, Any] | None:
        if not session_id:
            return None
        try:
            payload = self.llm.thread(session_id, summary_only=False)
        except RuntimeError:
            return None
        allowed_keys = {
            "thread_id",
            "message_count",
            "summary",
            "last_user_message",
            "last_assistant_message",
            "max_context_policy",
            "updated_at",
        }
        return {key: payload.get(key) for key in allowed_keys if key in payload}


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
        "--product-graph",
        default="data/everfit_product_graph.json",
        help="Path to the Everfit product dependency graph JSON file",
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

        if parsed.path == "/v1/product-graph/query":
            params = parse_qs(parsed.query)
            query = (params.get("query") or [""])[0].strip()
            if not query:
                self._write_error(400, "Missing required query parameter: query")
                return
            limit = self._parse_int((params.get("limit") or ["8"])[0], default=8)
            payload = APIHandler.service.query_product_graph(query=query, limit=limit)
            self._write_json(200 if payload.get("ok") else 500, payload)
            return

        if parsed.path == "/v1/billing-evidence/check":
            params = parse_qs(parsed.query)
            question = (params.get("question") or [""])[0].strip()
            if not question:
                self._write_error(400, "Missing required query parameter: question")
                return
            feature_id = self._parse_session_id((params.get("feature_id") or [""])[0])
            limit = self._parse_int((params.get("limit") or ["16"])[0], default=16)
            payload = APIHandler.service.check_billing_evidence(
                question=question,
                feature_id=feature_id,
                limit=limit,
            )
            self._write_json(200 if payload.get("ok") else 500, payload)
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

        if parsed.path == "/v1/product-graph/query":
            self._handle_product_graph_query(body)
            return

        if parsed.path == "/v1/billing-evidence/check":
            self._handle_billing_evidence(body)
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

    def _handle_product_graph_query(self, body: dict[str, Any]) -> None:
        query = str(body.get("query", "")).strip()
        if not query:
            self._write_error(400, "Missing required field: query")
            return
        limit = self._coerce_int(body.get("limit", 8), default=8)
        payload = APIHandler.service.query_product_graph(query=query, limit=limit)
        self._write_json(200 if payload.get("ok") else 500, payload)

    def _handle_billing_evidence(self, body: dict[str, Any]) -> None:
        question = str(body.get("question", "")).strip()
        if not question:
            self._write_error(400, "Missing required field: question")
            return
        feature_id = self._parse_session_id(body.get("feature_id", ""))
        limit = self._coerce_int(body.get("limit", 16), default=16)
        payload = APIHandler.service.check_billing_evidence(
            question=question,
            feature_id=feature_id,
            limit=limit,
        )
        self._write_json(200 if payload.get("ok") else 500, payload)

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
        product_graph_path=args.product_graph,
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
