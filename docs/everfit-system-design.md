# Everfit System Design

## Scope

This note captures the current runtime design of the Everfit Q&A stack in this repo.
It focuses on the live request path, thread/session handling, retrieval grounding, and the local Codex API integration.

## High-Level Topology

```mermaid
flowchart LR
    U[User / Browser] --> N[ngrok public URL<br/>optional demo edge]
    N --> W[Next.js Web App<br/>/chat /graph]

    W --> R1[Next API Routes<br/>/api/ask /api/retrieve /api/health /api/graph]
    R1 --> P[Python Codex Swarm API<br/>codex_swarm/api.py]

    P --> S[(SQLite Session Store<br/>data/session_memory.sqlite)]
    P --> C[Conversation Context Builder<br/>thread planner + facet builder]
    C --> G[SwarmVault Retriever<br/>graph + ranking + expansion]
    G --> J[(Everfit Help Graph JSON<br/>data/everfit_help_graph.json)]

    G --> E[Evidence Gate]
    E --> A[CodexAgent<br/>merge evidence + prompt assembly]
    A --> L[Local Codex API<br/>127.0.0.1:8789]
    L --> A

    A --> P
    P --> R1
    R1 --> W
    W --> U
```

## Ask Flow

```mermaid
sequenceDiagram
    participant User
    participant UI as Chat UI
    participant Next as Next /api/ask
    participant API as Python /v1/ask
    participant Store as SQLite session store
    participant Ctx as Context builder
    participant Ret as SwarmVault retriever
    participant Gate as Evidence gate
    participant LLM as Local Codex API

    User->>UI: Submit question
    UI->>Next: POST /api/ask
    Next->>API: Forward JSON payload
    API->>Store: Load prior turns by session_id
    API->>Ctx: Build standalone query + planner facets
    Ctx->>LLM: Planner / facet decomposition when needed
    API->>Ret: Retrieve graph evidence
    Ret->>Gate: Seed nodes + sources + related evidence
    Gate->>LLM: Answer request with grounded context
    LLM-->>API: Markdown answer
    API->>Store: Persist user turn + assistant turn
    API-->>Next: Answer + sources + debug payload
    Next-->>UI: JSON response
    UI-->>User: Render answer, sources, planner details
```

## Runtime Responsibilities

- `components/chat/chat-workspace.tsx`
  The interactive chat surface, session sidebar state, composer, and request dispatch.
- `app/api/ask/route.ts`
  The Next.js proxy that forwards UI requests to the Python backend.
- `codex_swarm/api.py`
  The Python HTTP layer that coordinates health, retrieval, and ask endpoints.
- `codex_swarm/context.py`
  The thread-aware context builder that derives standalone queries, planner intent, and retrieval facets.
- `codex_swarm/graph.py`
  The local graph-backed retriever over the Everfit help-center corpus.
- `codex_swarm/agent.py`
  The orchestration layer that merges retrieval branches, applies the evidence gate, and asks the local LLM for the final answer.
- `codex_swarm/llm.py`
  The local OpenAI-compatible client for `127.0.0.1:8789`.

## Data / State

- `data/everfit_help_graph.json`
  The retrieved knowledge base used for grounding.
- `data/session_memory.sqlite`
  Persistent session memory keyed by `session_id`.
- Local Codex thread memory
  The local Codex API also keeps its own thread state keyed by `thread_id` when `ephemeral=false`.

## Current Design Intent

- Product boundary:
  Everfit product/help-center Q&A only.
- Retrieval boundary:
  The model should answer from retrieved Everfit evidence, not general world knowledge.
- Thread boundary:
  Sessions are moving toward threaded behavior through `session_id`, planner state, retrieval facets, and local thread memory.
- Deployment boundary:
  For demo use, the browser talks only to the Next app; the Python API stays private behind the Next proxy.

## Notes

- `ngrok` only needs to expose the Next app port.
- The Python backend remains private on `127.0.0.1:8051`.
- The local Codex API remains private on `127.0.0.1:8789`.
- If demo traffic is slow, the biggest latency source is usually the local Codex model call, not the Next proxy.
