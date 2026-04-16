# Everfit VoltAgent Service

This service is the VoltAgent orchestration layer for Everfit CS/Product
knowledge. It wraps the existing Python backend and product dependency graph
with typed tools, specialist agents, guardrails, memory, and VoltOps
observability.

## What It Adds

- `Everfit Knowledge Supervisor`
- `Everfit CS Answer Agent`
- `Everfit Product Knowledge Agent`
- `Everfit Billing Entitlement Agent`
- `Everfit Knowledge Gap Agent`

Read-only tools:

- `retrieveEverfitEvidence`
- `askEverfit`
- `queryProductGraph`
- `checkBillingEvidence`
- `recordKnowledgeGap`

No Slack/Gmail/ticket actions are enabled in this phase.

## Run

Start the existing Python API first:

```bash
/opt/homebrew/bin/python3.13 -m codex_swarm.api --host 127.0.0.1 --port 8051
```

Then start VoltAgent:

```bash
bun run dev:voltagent
```

VoltAgent runs on `http://127.0.0.1:3141` by default and can be inspected in
VoltOps Console.

## Environment

- `VOLTAGENT_MODEL`: model string used by VoltAgent, default `openai/gpt-4o-mini`.
- `VOLTAGENT_OPENAI_BASE_URL`: optional OpenAI-compatible model endpoint. Use `http://127.0.0.1:8789/v1` to reuse the same local Codex/OpenAI-compatible model API used by the Python backend.
- `LOCAL_LLM_BASE_URL`: fallback model endpoint if `VOLTAGENT_OPENAI_BASE_URL` is not set.
- `VOLTAGENT_OPENAI_API_KEY`: optional API key for the OpenAI-compatible model endpoint. Defaults to `OPENAI_API_KEY`, then `local`.
- `VOLTAGENT_HOST`: default `127.0.0.1`.
- `VOLTAGENT_PORT`: default `3141`.
- `EVERFIT_API_BASE_URL`: default `http://127.0.0.1:8051`. This is the Everfit Python API for tools, not the LLM model provider endpoint.
- `EVERFIT_PRODUCT_GRAPH_PATH`: default `data/everfit_product_graph.json`.
- `VOLTAGENT_MEMORY_PATH`: default `.voltagent/memory.db`.

Billing/package/limit questions must pass `checkBillingEvidence`; otherwise the
agent should return missing or weak evidence instead of guessing.
