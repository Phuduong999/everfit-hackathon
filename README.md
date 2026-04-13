# Everfit Help Center -> SwarmVault -> Local Codex API

Minimal Python scaffold for an agent flow where:

1. `Codex` acts as the orchestrator.
2. `SwarmVault` provides grounded context from a local knowledge graph.
3. The local Codex API handles reasoning through an OpenAI-compatible API.

## Architecture

```text
User request
  -> Codex agent
  -> SwarmVault retrieval
  -> Prompt assembly
  -> Local LLM API
  -> Final answer
```

## Project Layout

```text
codex_swarm/
  agent.py      # Orchestrates retrieval + model call
  api.py        # Local HTTP JSON API
  cli.py        # Command-line entrypoint
  graph.py      # JSON-backed SwarmVault implementation
  help_center.py # Everfit Help Center sitemap + article ingester
  llm.py        # OpenAI-compatible local client
data/
  everfit_help_graph.json
  swarmvault.json      # legacy demo file, not used by default
```

## Requirements

- Python 3.11+
- The local Codex API described in `/Users/duongthanhphu/Documents/Obsidian Vault/Codex Local API Guide.md`
  - Default endpoint: `http://127.0.0.1:8789/v1`
  - Default model: `gpt-5-codex-mini`

## Quick Start

```bash
cp .env.example .env
python3 -m codex_swarm.help_center --output data/everfit_help_graph.json
python3 -m codex_swarm --dry-run --show-context "How do I add a client?"
```

To call the local Codex API:

```bash
export LOCAL_LLM_BASE_URL=http://127.0.0.1:8789/v1
export LOCAL_LLM_MODEL=gpt-5-codex-mini
python3 -m codex_swarm "How do I add a client?"
```

To ingest the official Everfit Help Center as the default knowledge base:

```bash
python3 -m codex_swarm.help_center --output data/everfit_help_graph.json
python3 -m codex_swarm --show-context "How do I add a client?"
```

To answer with source references and URLs:

```bash
python3 -m codex_swarm "How do I add a client?"
```

To run a local HTTP JSON API:

```bash
python3 -m codex_swarm.api --host 127.0.0.1 --port 8051 --session-store data/session_memory.sqlite
```

Then call it with:

```bash
curl -s http://127.0.0.1:8051/health | jq

curl -s http://127.0.0.1:8051/v1/ask \
  -H 'Content-Type: application/json' \
  -d '{
    "query": "How do I add a client?",
    "include_context": false,
    "include_prompt": false
  }' | jq
```

Reuse the same `session_id` across requests if you want follow-up questions to inherit prior chat context:

```bash
curl -s http://127.0.0.1:8051/v1/ask \
  -H 'Content-Type: application/json' \
  -d '{
    "session_id": "demo-session-1",
    "query": "How do I add a client?"
  }' | jq

curl -s http://127.0.0.1:8051/v1/ask \
  -H 'Content-Type: application/json' \
  -d '{
    "session_id": "demo-session-1",
    "query": "What about adding many at once?"
  }' | jq
```

To run the Mantine + Next.js console with Bun:

```bash
bun install
bun run build
bun run start:stack
```

The web UI runs on `http://127.0.0.1:3100` and proxies requests to the local Python API on `http://127.0.0.1:8051`.

## Configuration

Environment variables:

- `LOCAL_LLM_BASE_URL`: Base URL for the local OpenAI-compatible server.
- `LOCAL_LLM_MODEL`: Model name exposed by the local Codex API.
- `LOCAL_LLM_CWD`: Workspace path passed to the local Codex API.
- `LOCAL_LLM_SANDBOX`: Sandbox mode, usually `read-only` or `workspace-write`.
- `LOCAL_LLM_REASONING_EFFORT`: `low`, `medium`, or `high`.
- `LOCAL_LLM_EPHEMERAL`: Whether to avoid long-lived sessions. Defaults to `true`.
- `LOCAL_LLM_TIMEOUT`: Request timeout in seconds. Defaults to `60`.

## Notes

- `SwarmVault` is intentionally simple here: it uses a JSON file and keyword scoring.
- The Everfit Help Center ingester reads `https://help.everfit.io/sitemap.xml`, then parses collection and article pages from `https://help.everfit.io/en/`.
- Collection and subcollection names are enriched from article breadcrumbs, so the graph is not limited to the 17 collection pages exposed in the sitemap.
- Answers are prompted to cite retrieved sources with ids like `[S1]`, and the CLI prints the matching URLs after the answer.
- The local API exposes `GET /health`, `POST /v1/ask`, and `POST or GET /v1/retrieve`.
- Conversation memory is persisted in `data/session_memory.sqlite` by default, so session context survives API restarts.
- `--dry-run` prints the generated prompt without calling the local LLM.
- LLM calls are wired to the local Codex API, not external model providers.
- The knowledge graph can be replaced later with a real graph database or vector-backed retriever.
