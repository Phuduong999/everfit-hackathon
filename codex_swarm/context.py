from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sqlite3
from threading import Lock
from typing import Any

from .llm import LocalLLMClient


CONTEXT_BUILDER_SYSTEM_PROMPT = """You build conversation context for a retrieval-augmented support assistant.
Return strict JSON only.
Do not wrap the JSON in markdown fences.
Do not invent product facts that are absent from the conversation.
Rewrite the current user request into a standalone retrieval query when the request depends on prior turns.
Keep the standalone query concise and faithful to the user's wording."""

REFERENCE_PATTERN = re.compile(
    r"\b(it|this|that|those|these|they|them|he|she|there|here|same|again|more|also|then)\b",
    re.IGNORECASE,
)
JSON_OBJECT_PATTERN = re.compile(r"\{.*\}", re.DOTALL)


@dataclass(frozen=True)
class ConversationTurn:
    role: str
    content: str


@dataclass(frozen=True)
class BuiltContext:
    session_id: str | None
    current_query: str
    standalone_query: str
    conversation_summary: str
    carryover_entities: list[str]
    retrieval_hints: list[str]
    recent_turns: list[ConversationTurn]
    used_memory: bool

    def to_payload(self) -> dict[str, Any]:
        return {
            "session_id": self.session_id,
            "current_query": self.current_query,
            "standalone_query": self.standalone_query,
            "conversation_summary": self.conversation_summary,
            "carryover_entities": self.carryover_entities,
            "retrieval_hints": self.retrieval_hints,
            "used_memory": self.used_memory,
            "turn_count": len(self.recent_turns),
            "recent_turns": [
                {
                    "role": turn.role,
                    "content": turn.content,
                }
                for turn in self.recent_turns
            ],
        }

    def format_for_prompt(self) -> str:
        parts = [
            f"Current user request: {self.current_query}",
            f"Standalone retrieval query: {self.standalone_query}",
        ]
        if self.conversation_summary:
            parts.append(f"Conversation summary: {self.conversation_summary}")
        if self.carryover_entities:
            parts.append(
                "Carry-over entities: " + ", ".join(self.carryover_entities)
            )
        if self.retrieval_hints:
            parts.append(
                "Retrieval hints: " + "; ".join(self.retrieval_hints)
            )
        if self.recent_turns:
            parts.append("Recent turns:")
            parts.extend(
                f"- {turn.role}: {turn.content}" for turn in self.recent_turns
            )
        return "\n".join(parts)


class ConversationSessionStore:
    def __init__(
        self,
        db_path: str | Path = "data/session_memory.sqlite",
        max_sessions: int = 128,
        max_turns_per_session: int = 12,
    ) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.max_sessions = max_sessions
        self.max_turns_per_session = max_turns_per_session
        self._lock = Lock()
        self._connection = sqlite3.connect(self.db_path, check_same_thread=False)
        self._connection.row_factory = sqlite3.Row
        self._initialize_database()

    def snapshot(self, session_id: str | None) -> list[ConversationTurn]:
        if not session_id:
            return []
        with self._lock:
            rows = self._connection.execute(
                """
                SELECT role, content
                FROM turns
                WHERE session_id = ?
                ORDER BY id DESC
                LIMIT ?
                """,
                (session_id, self.max_turns_per_session),
            ).fetchall()
        return [
            ConversationTurn(role=row["role"], content=row["content"])
            for row in reversed(rows)
        ]

    def append_turn(self, session_id: str | None, role: str, content: str) -> None:
        if not session_id:
            return

        normalized_content = " ".join(content.split()).strip()
        if not normalized_content:
            return

        with self._lock:
            updated_at = self._timestamp()
            self._connection.execute(
                """
                INSERT INTO sessions (session_id, updated_at)
                VALUES (?, ?)
                ON CONFLICT(session_id) DO UPDATE SET updated_at = excluded.updated_at
                """,
                (session_id, updated_at),
            )
            self._connection.execute(
                """
                INSERT INTO turns (session_id, role, content, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (session_id, role, normalized_content, updated_at),
            )
            self._trim_session_turns(session_id)
            self._evict_if_needed()
            self._connection.commit()

    def active_session_count(self) -> int:
        with self._lock:
            row = self._connection.execute(
                "SELECT COUNT(*) AS count FROM sessions"
            ).fetchone()
        return int(row["count"]) if row is not None else 0

    def _initialize_database(self) -> None:
        with self._lock:
            self._connection.execute("PRAGMA journal_mode = WAL")
            self._connection.execute("PRAGMA foreign_keys = ON")
            self._connection.execute(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    session_id TEXT PRIMARY KEY,
                    updated_at REAL NOT NULL
                )
                """
            )
            self._connection.execute(
                """
                CREATE TABLE IF NOT EXISTS turns (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
                )
                """
            )
            self._connection.commit()

    def _trim_session_turns(self, session_id: str) -> None:
        self._connection.execute(
            """
            DELETE FROM turns
            WHERE session_id = ?
              AND id NOT IN (
                SELECT id
                FROM turns
                WHERE session_id = ?
                ORDER BY id DESC
                LIMIT ?
              )
            """,
            (session_id, session_id, self.max_turns_per_session),
        )

    def _evict_if_needed(self) -> None:
        row = self._connection.execute(
            "SELECT COUNT(*) AS count FROM sessions"
        ).fetchone()
        session_count = int(row["count"]) if row is not None else 0
        if session_count <= self.max_sessions:
            return
        overflow = session_count - self.max_sessions
        stale_rows = self._connection.execute(
            """
            SELECT session_id
            FROM sessions
            ORDER BY updated_at ASC
            LIMIT ?
            """,
            (overflow,),
        ).fetchall()
        for row in stale_rows:
            self._connection.execute(
                "DELETE FROM sessions WHERE session_id = ?",
                (row["session_id"],),
            )

    @staticmethod
    def _timestamp() -> float:
        return datetime.now(timezone.utc).timestamp()


class ConversationContextBuilder:
    def __init__(self, llm: LocalLLMClient, history_window: int = 6) -> None:
        self.llm = llm
        self.history_window = history_window

    def build(
        self,
        current_query: str,
        turns: list[ConversationTurn],
        session_id: str | None = None,
    ) -> BuiltContext:
        normalized_query = " ".join(current_query.split()).strip()
        recent_turns = [
            ConversationTurn(role=turn.role, content=self._trim(turn.content))
            for turn in turns[-self.history_window :]
        ]

        if not recent_turns:
            return BuiltContext(
                session_id=session_id,
                current_query=normalized_query,
                standalone_query=normalized_query,
                conversation_summary="",
                carryover_entities=[],
                retrieval_hints=[],
                recent_turns=[],
                used_memory=False,
            )

        try:
            llm_payload = self._run_llm_builder(
                current_query=normalized_query,
                recent_turns=recent_turns,
            )
            standalone_query = (
                str(llm_payload.get("standalone_query", "")).strip() or normalized_query
            )
            conversation_summary = str(
                llm_payload.get("conversation_summary", "")
            ).strip()
            carryover_entities = self._normalize_string_list(
                llm_payload.get("carryover_entities")
            )
            retrieval_hints = self._normalize_string_list(
                llm_payload.get("retrieval_hints")
            )
            used_memory = (
                standalone_query != normalized_query
                or bool(conversation_summary)
                or bool(carryover_entities)
                or bool(retrieval_hints)
            )
            return BuiltContext(
                session_id=session_id,
                current_query=normalized_query,
                standalone_query=standalone_query,
                conversation_summary=conversation_summary or self._fallback_summary(recent_turns),
                carryover_entities=carryover_entities,
                retrieval_hints=retrieval_hints,
                recent_turns=recent_turns,
                used_memory=used_memory,
            )
        except RuntimeError:
            return self._fallback_context(
                current_query=normalized_query,
                recent_turns=recent_turns,
                session_id=session_id,
            )

    def _run_llm_builder(
        self,
        current_query: str,
        recent_turns: list[ConversationTurn],
    ) -> dict[str, Any]:
        prompt = {
            "current_query": current_query,
            "recent_turns": [
                {"role": turn.role, "content": turn.content}
                for turn in recent_turns
            ],
            "return_schema": {
                "standalone_query": "string",
                "conversation_summary": "string",
                "carryover_entities": ["string"],
                "retrieval_hints": ["string"],
            },
        }
        response = self.llm.chat(
            [
                {"role": "system", "content": CONTEXT_BUILDER_SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": json.dumps(prompt, ensure_ascii=False, indent=2),
                },
            ],
            temperature=0.0,
        )
        return self._parse_json_object(response)

    def _fallback_context(
        self,
        current_query: str,
        recent_turns: list[ConversationTurn],
        session_id: str | None,
    ) -> BuiltContext:
        previous_user_turns = [
            turn.content for turn in recent_turns if turn.role == "user"
        ]
        last_user_turn = previous_user_turns[-1] if previous_user_turns else ""
        standalone_query = current_query
        retrieval_hints: list[str] = []
        if last_user_turn and self._looks_contextual(current_query):
            standalone_query = f"{current_query} Context from previous user turn: {last_user_turn}"
            retrieval_hints.append(f"Previous user turn: {last_user_turn}")

        return BuiltContext(
            session_id=session_id,
            current_query=current_query,
            standalone_query=standalone_query,
            conversation_summary=self._fallback_summary(recent_turns),
            carryover_entities=self._carryover_candidates(recent_turns),
            retrieval_hints=retrieval_hints,
            recent_turns=recent_turns,
            used_memory=standalone_query != current_query or bool(retrieval_hints),
        )

    @staticmethod
    def _parse_json_object(text: str) -> dict[str, Any]:
        match = JSON_OBJECT_PATTERN.search(text)
        candidate = match.group(0) if match else text
        try:
            payload = json.loads(candidate)
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"Invalid context-builder JSON: {text}") from exc
        if not isinstance(payload, dict):
            raise RuntimeError(f"Context-builder payload must be an object: {payload}")
        return payload

    @staticmethod
    def _normalize_string_list(value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        normalized: list[str] = []
        for item in value:
            if not isinstance(item, str):
                continue
            compact = " ".join(item.split()).strip()
            if compact:
                normalized.append(compact)
        return normalized[:8]

    @staticmethod
    def _trim(text: str, max_chars: int = 320) -> str:
        compact = " ".join(text.split()).strip()
        if len(compact) <= max_chars:
            return compact
        return compact[: max_chars - 3].rstrip() + "..."

    @staticmethod
    def _fallback_summary(recent_turns: list[ConversationTurn]) -> str:
        if not recent_turns:
            return ""
        summary_parts = []
        for turn in recent_turns[-4:]:
            summary_parts.append(f"{turn.role}: {ConversationContextBuilder._trim(turn.content, 120)}")
        return " | ".join(summary_parts)

    @staticmethod
    def _carryover_candidates(recent_turns: list[ConversationTurn]) -> list[str]:
        candidates: list[str] = []
        for turn in recent_turns:
            for match in re.findall(r"\b[A-Z][A-Za-z0-9+/ -]{2,}\b", turn.content):
                compact = " ".join(match.split()).strip()
                if compact and compact not in candidates:
                    candidates.append(compact)
        return candidates[:6]

    @staticmethod
    def _looks_contextual(query: str) -> bool:
        normalized = query.strip().lower()
        if len(normalized.split()) <= 5:
            return True
        if normalized.startswith(("and ", "also ", "what about ", "how about ", "then ")):
            return True
        return bool(REFERENCE_PATTERN.search(normalized))
