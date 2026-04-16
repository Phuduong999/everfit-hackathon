# VoltAgent System Design for Everfit CS Knowledge

## Intent

VoltAgent should be added as the orchestration and observability layer for the
Everfit CS/Product knowledge system. It should not replace the existing Python
retrieval backend, Help Center graph, or product dependency graph.

The job of VoltAgent is to:

- expose typed tools for Everfit knowledge access;
- route questions to the right agent/tool path;
- enforce evidence guardrails around billing/package/limit claims;
- make tool calls, sources, and failures inspectable in VoltOps;
- run future knowledge-ops workflows such as ingest, extraction, review, and
  missing-evidence detection.

## Implementation Status

Phase 1 is implemented under `services/voltagent`:

- `services/voltagent/src/index.ts`
- `services/voltagent/src/agents.ts`
- `services/voltagent/src/tools.ts`
- `services/voltagent/src/product-graph.ts`
- `services/voltagent/src/guardrails.ts`

Run it with:

```bash
bun run dev:voltagent
```

External actions/triggers remain intentionally disabled.

Provider config is split intentionally:

- `EVERFIT_API_BASE_URL=http://127.0.0.1:8051` is the Everfit Python API used by tools.
- `VOLTAGENT_OPENAI_BASE_URL` or `LOCAL_LLM_BASE_URL` is the OpenAI-compatible LLM provider endpoint used by VoltAgent itself, for example `http://127.0.0.1:8789/v1`.

## Why VoltAgent Fits

Official VoltAgent docs frame the framework as a TypeScript system for agents
with tools, memory, workflows, and LLM observability:

- Overview: https://voltagent.dev/docs/overview/
- Tools: https://voltagent.dev/docs/agents/tools/
- Custom retrievers/RAG: https://voltagent.dev/docs/rag/custom-retrievers/
- Memory: https://voltagent.dev/docs/agents/memory/overview/
- Guardrails: https://voltagent.dev/docs/guardrails/overview/
- Workflows: https://voltagent.dev/docs/workflows/overview/
- Sub-agents: https://voltagent.dev/docs/agents/sub-agents/
- Observability: https://voltagent.dev/docs/observability/overview/
- Actions & Triggers: https://voltagent.dev/actions-triggers-docs/
- Deployment: https://voltagent.dev/docs/deployment/overview/

## Design Principle

Keep the knowledge source-of-truth in this repo:

- `data/everfit_help_graph.json`
- `data/everfit_product_graph.json`
- `data/everfit_entitlement_seed.json`
- Python API: `codex_swarm.api`

Use VoltAgent as the controlled runtime around that source of truth.

This avoids putting billing/package truth inside prompts or unmanaged RAG
chunks. Billing claims must be supported by pricing, billing-article, or
internal entitlement evidence.

## High-Level Architecture

```mermaid
flowchart TD
    User["CS / Product user"] --> Surface["Knowledge UI / Slack / VoltOps Console"]
    Surface --> Runtime["VoltAgent Runtime<br/>services/voltagent"]

    Runtime --> Supervisor["Everfit Knowledge Supervisor"]
    Supervisor --> CSAgent["CS Answer Agent"]
    Supervisor --> ProductAgent["Product Knowledge Agent"]
    Supervisor --> BillingAgent["Billing Entitlement Agent"]
    Supervisor --> GapAgent["Knowledge Gap Agent"]

    CSAgent --> Tools["Everfit Tool Registry"]
    ProductAgent --> Tools
    BillingAgent --> Tools
    GapAgent --> Tools

    Tools --> Ask["askEverfit<br/>Python /v1/ask"]
    Tools --> Retrieve["retrieveEverfitEvidence<br/>Python /v1/retrieve"]
    Tools --> ProductGraph["queryProductGraph<br/>data/everfit_product_graph.json"]
    Tools --> BillingCheck["checkBillingEvidence"]
    Tools --> Gap["recordKnowledgeGap"]

    Ask --> PyAPI["codex_swarm.api"]
    Retrieve --> PyAPI
    PyAPI --> HelpGraph["Help Center graph"]
    PyAPI --> ProductGraphData["Product dependency graph"]

    ProductGraph --> ProductGraphData
    BillingCheck --> ProductGraphData

    Runtime --> Guardrails["VoltAgent Guardrails"]
    Guardrails --> Answer["Answer with source citations"]
    Guardrails --> Block["Block / needs more evidence"]

    Runtime --> VoltOps["VoltOps traces, tool calls, evals, memory explorer"]
```

## Agent Design

### Everfit Knowledge Supervisor

Use a supervisor agent only when sub-agent delegation actually helps. The
supervisor should route, not synthesize unsupported facts.

Responsibilities:

- classify intent: usage, billing, entitlement, permission, troubleshooting,
  knowledge gap;
- delegate to the narrowest sub-agent;
- combine sub-agent outputs only when every claim is source-backed;
- keep answer structure consistent for Team CS.

### CS Answer Agent

Purpose:

- answer user-facing “how do I use this feature?” questions;
- call `retrieveEverfitEvidence` and `askEverfit`;
- include steps and citations.

Memory:

- use conversation memory for CS threads;
- do not store billing truth in memory;
- do not let memory override current retrieved evidence.

### Product Knowledge Agent

Purpose:

- explain feature dependencies and product surfaces;
- query `queryProductGraph`;
- return feature, surface, workflow, permission, source path.

### Billing Entitlement Agent

Purpose:

- answer only package, add-on, pricing, quota, slot, tier, and billing-period
  questions;
- call `checkBillingEvidence` first;
- refuse or mark `needs_review` when evidence is missing or only weakly
  supported.

Recommended default:

- set this sub-agent to structured output with Zod when possible:
  `answer_status`, `claims`, `sources`, `review_required`.

### Knowledge Gap Agent

Purpose:

- create structured “missing evidence” outputs;
- classify the missing layer:
  - missing pricing evidence;
  - missing package entitlement mapping;
  - missing workflow source;
  - missing permission source;
  - contradictory sources.

This can later write to Linear/Notion/Airtable/Slack via VoltOps Actions, but
initially it should only return JSON.

## Tool Design

VoltAgent tools should be Zod-typed and read-only first. Tool descriptions must
be explicit because the model uses the description to decide when to call tools.

### `retrieveEverfitEvidence`

Use when the question asks how a feature works.

Input:

- `query`
- `sessionId`
- `topK`
- `includeContext`

Output:

- sources
- retrieval nodes
- evidence gate
- context builder metadata

Backend:

- POST `/api/retrieve` or Python `/v1/retrieve`

### `askEverfit`

Use when the answer path can be delegated to the existing Python answerer.

Input:

- `query`
- `sessionId`
- `includeContext`

Output:

- answer
- sources
- evidence gate
- codex thread debug

Backend:

- POST `/api/ask` or Python `/v1/ask`

### `queryProductGraph`

Use when the question mentions feature dependencies, role, surface, plan,
package, add-on, usage, quota, or limits.

Input:

- `query`
- optional `featureId`
- optional `factType`

Output:

- matching features
- matching entitlements
- matching limits
- evidence facts
- source documents

Backend:

- direct JSON query over `data/everfit_product_graph.json` for the first
  version;
- later replace with SQLite/Postgres/graph DB if query complexity grows.

### `checkBillingEvidence`

Use before any billing/package/limit answer.

Input:

- `question`
- optional `featureId`

Output:

- `status`: `sufficient | weak | missing | conflict`
- `billingSources`
- `claims`
- `reviewRequired`

Rule:

- pass only if a claim is supported by `pricing`, `billing_article`, or
  `internal_entitlement` source type.

### `recordKnowledgeGap`

Use when evidence is missing or contradictory.

Input:

- `question`
- `gapType`
- `missingSourceType`
- `candidateSources`

Phase 1 output:

- JSON only, no external side effect.

Phase 2:

- create ticket or send Slack message after explicit integration setup.

## Guardrails

Use VoltAgent output guardrails for:

- block billing/package/limit claims without `checkBillingEvidence.status =
  sufficient`;
- require citations for factual claims;
- redact PII from pasted CS tickets;
- enforce answer shape for CS:
  - short answer;
  - steps;
  - package/billing constraints;
  - sources;
  - missing evidence.

Use input guardrails for:

- reject unrelated general questions;
- detect PII-heavy ticket text and route to redaction before model calls.

## RAG Strategy

Use custom retrievers/tools first, not the managed VoltAgent Knowledge Base as
the source of truth.

Reason:

- current graph already contains article relationships;
- product dependency graph has structured entitlement/fact metadata;
- billing facts need source-type checks, not just semantic chunks.

Managed VoltAgent Knowledge Base can be used later for:

- broad semantic search over internal PDFs/docs;
- non-authoritative background docs;
- search analytics.

It should not be the only source for billing/package truth.

## Memory Strategy

Use VoltAgent memory for conversation continuity and debugging, not as product
truth.

Recommended:

- LibSQL memory for local/self-hosted persistence;
- `userId = cs_user_id`;
- `conversationId = everfit_thread_id`;
- working memory stores compact thread state:
  - current feature;
  - last retrieved source ids;
  - last evidence gate status;
  - unresolved gap ids.

Do not store:

- plan entitlements as free-form memory;
- pricing facts not linked to sources;
- user-provided guesses as facts.

## Workflow Design

VoltAgent Workflows are preview, so use them for internal knowledge ops first,
not critical production answer serving.

Recommended workflows:

### `ingestProductKnowledge`

1. crawl Help Center;
2. crawl or seed official pricing/feature pages;
3. build product graph;
4. run extraction quality checks;
5. produce review report.

### `reviewBillingFacts`

1. find facts with `review_status = needs_review`;
2. group by source/feature;
3. output review checklist;
4. later create ticket/action after integration is approved.

### `detectKnowledgeGaps`

1. run eval question set;
2. find missing billing/package/permission evidence;
3. produce gap report.

## Observability

VoltOps should be used to trace:

- supervisor routing;
- sub-agent delegation;
- tool calls and outputs;
- evidence gate pass/fail;
- billing source used;
- token/latency/error metrics.

For this use case, observability is one of the strongest reasons to add
VoltAgent. Team CS needs to debug why an answer cited a source or why it refused
to answer.

## Actions & Triggers

Do not start with Slack/Gmail automation.

Phase 1 should be manual UI/console invocation only.

Phase 2 triggers:

- Slack question in a CS channel;
- scheduled ingestion check;
- scheduled eval run.

Phase 2 actions:

- Slack response draft;
- Airtable/Notion/Linear knowledge gap record;
- Postgres write for review status, if a DB is introduced.

## Deployment Recommendation

Start as a separate Node service:

- path: `services/voltagent`;
- port: `3141`;
- server: `@voltagent/server-hono`;
- memory: LibSQL under `.voltagent/memory.db`;
- tools call existing Next/Python endpoints.

Do not move this into Next API routes initially. Keeping it separate makes
VoltOps tracing, long-running workflows, and future triggers cleaner.

For production, choose Node.js if using long-running tasks and local graph
files. Use serverless/edge only after moving graph access to remote storage or
HTTP APIs.

## Phased Implementation

### Phase 1: Read-Only Adapter

- Add `services/voltagent`.
- Add `askEverfit`, `retrieveEverfitEvidence`, `queryProductGraph`,
  `checkBillingEvidence`.
- Add one `Everfit Knowledge Agent`.
- No external actions.

### Phase 2: Guardrails And Structured Billing

- Add billing output guardrail.
- Add structured `Billing Entitlement Agent`.
- Require citations and `reviewRequired` field for billing answers.

### Phase 3: Supervisor + Sub-agents

- Add supervisor only after the tools are stable.
- Add CS, Product, Billing, and Gap agents.
- Keep `maxSteps` bounded to avoid runaway tool loops.

### Phase 4: Knowledge Ops Workflows

- Add ingest/review/gap workflows.
- Keep workflows internal until stable because VoltAgent workflows are still
  marked preview in the docs.

### Phase 5: Integrations

- Add Slack trigger and action only after evidence guardrails pass evals.
- Add ticket/action creation for knowledge gaps only after approval.

## Non-Goals

- Do not replace the Python backend in the first implementation.
- Do not treat generic semantic RAG as sufficient for billing/package claims.
- Do not allow external actions in phase 1.
- Do not let conversation memory override current retrieved evidence.
- Do not add managed KB as the only source of pricing truth.

## Acceptance Criteria

- A billing/package/limit question calls `checkBillingEvidence`.
- If no entitlement evidence exists, the answer refuses or marks
  `needs_review`.
- Tool calls and evidence gate outcome are visible in VoltOps.
- Every factual answer includes source URLs.
- No Slack/Gmail/ticket side effects happen until explicitly enabled.
