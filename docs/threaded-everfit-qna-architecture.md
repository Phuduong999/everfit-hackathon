# Threaded Everfit Q&A on Codex

## Intent

This note captures the target direction for the system:

- Keep the product boundary of an Everfit product/help-center Q&A bot.
- Move toward a Codex-style threaded chat model underneath.
- Treat each web chat thread as a real session/thread, not just a sequence of isolated queries.

The current system is not there yet. It is closer to a retrieval-grounded Q&A bot with session memory.

## Current Architecture

```text
Web Chat UI
  -> Next /api/ask
  -> Python /v1/ask
  -> session lookup (SQLite)
  -> context builder
  -> retrieval over Everfit graph
  -> prompt assembly
  -> local Codex-compatible model
  -> answer + sources
  -> persist session turn
  -> return to UI
```

### Main components

- UI: `components/chat/chat-workspace.tsx`
- Next proxy: `app/api/ask/route.ts`
- Python API: `codex_swarm/api.py`
- Session/context memory: `codex_swarm/context.py`
- Retrieval graph: `codex_swarm/graph.py`
- Answer synthesis: `codex_swarm/agent.py`
- Local model bridge: `codex_swarm/llm.py`

## What The Current System Already Covers

### 1. Thread/session basics

- The web UI has chat sessions and a sidebar.
- Each request carries a `session_id`.
- Backend stores turns in SQLite.

Status: partially covered.

### 2. Everfit-only product scope

- The bot is now constrained to Everfit help/product scope.
- Out-of-scope queries are rejected as unsupported.

Status: mostly covered.

### 3. Retrieval grounding

- The answer path uses a local Everfit knowledge graph.
- The answerer is expected to ground on retrieved sources.
- Query normalization and lightweight synonym rules are already present.

Status: mostly covered.

### 4. Follow-up support

- Session history exists.
- Context builder rewrites some follow-up queries into standalone retrieval queries.
- Lightweight heuristics exist for phrases like `how about ...`, `meal plan generation`, `food search`, and vague detail-followups.

Status: partially covered, still heuristic.

## What Is Still Missing Relative to the Target Idea

The target idea is:

- front-end remains an Everfit product Q&A bot
- but the underlying execution model behaves like threaded Codex sessions

The system still falls short in the following ways.

### 1. Sessions are not yet first-class runtime threads

Current sessions are mostly:

- UI session ids
- persisted chat history
- a context builder that reconstructs meaning each turn

Missing:

- stable thread runtime state
- thread summary/state object
- resolved topic memory per thread
- last evidence bundle per thread
- resumable reasoning state

### 2. Codex is not yet acting as a true thread engine

Current model behavior:

- one request in
- prompt assembled from retrieval + session history
- one answer out

This is still closer to:

- retrieval bot with memory

than to:

- a real threaded Codex runtime continuing the same task state

### 3. Follow-up continuity is still heuristic

The system currently depends on:

- contextual query detection
- pronoun detection
- standalone query rewriting
- custom normalization rules

That helps, but it is still compensating for the lack of a true thread-native state layer.

### 4. Retrieval is still the center of gravity

That is correct for product Q&A, but architecturally it means the system behaves more like:

- RAG first, thread second

than:

- threaded Codex orchestration with retrieval as a tool

## Current Coverage Estimate

- UI thread concept: 80%
- backend session persistence: 70%
- follow-up continuity: 55%
- Codex-native thread behavior: 25%
- Everfit product boundary: 85%
- retrieval grounding: 80%

## Best Description of the Current System

The current system is best described as:

- Everfit RAG bot with session memory

It is not yet best described as:

- Everfit threaded Codex assistant

## Target Architecture

```text
Web Thread UI
  -> Thread API
  -> Thread Runtime
      - thread state
      - summary
      - resolved topic
      - last evidence
  -> Retrieval Planner
  -> Everfit Graph Retriever
  -> Evidence Gate
  -> Codex Answer Synthesizer
  -> Persist thread state + transcript
```

## Desired Roles in the Target System

### Presentation layer

- chat UI
- session/thread sidebar
- source rendering
- loading/status streaming

### Thread runtime layer

- canonical thread id
- transcript
- thread summary
- resolved topic/entity
- last evidence pack
- follow-up state

### Retrieval planner layer

- derive retrieval query from:
  - current user turn
  - thread state
  - prior resolved topic

### Knowledge layer

- Everfit graph
- help-center sources
- normalization rules
- topic/entity linking

### Evidence gate layer

- decide whether retrieved evidence is sufficient
- if sufficient: answer
- if weak but close: answer via closest documented workflow
- if unsupported: refuse cleanly

### Answer synthesis layer

- Codex-compatible model writes the answer
- still constrained to Everfit evidence
- uses thread context, but does not outrun the corpus

## Recommended Transition Plan

This should not start with a full rewrite.

### Step 1. Stabilize thread identity

Add persistent per-thread fields such as:

- `thread_summary`
- `last_resolved_topic`
- `last_resolved_entity`
- `last_source_ids`
- `last_retrieval_query`

Goal:

- reduce dependence on fragile prompt-only follow-up reconstruction

### Step 2. Separate retrieval planning from answer generation

Make the request path explicit:

1. read thread state
2. plan retrieval query
3. retrieve evidence
4. decide evidence sufficiency
5. synthesize answer
6. persist updated thread state

Goal:

- create a cleaner boundary between thread reasoning and document search

### Step 3. Promote sessions into thread runtime objects

A session should stop being just message history.

It should become:

- transcript
- topic memory
- evidence memory
- status
- normalization/planning metadata

Goal:

- get closer to Codex-style threaded continuation without losing product scope

## Guardrails That Must Stay

Even in the threaded Codex version, these rules should remain:

- only answer within Everfit product/help-center scope
- retrieval evidence remains the source of truth
- unsupported or weakly supported queries must not turn into generic world-knowledge answers
- follow-up memory must not override corpus truth

## Product Framing

The intended product is not:

- a general Codex assistant

The intended product is:

- an Everfit product Q&A assistant
- with threading, follow-up handling, continuity, and reasoning style closer to Codex

## Summary

Current:

- Everfit retrieval-grounded Q&A bot with session memory

Target:

- Everfit product Q&A assistant on top of a threaded Codex-style session model

Practical takeaway:

- the current system already covers web chat, session ids, retrieval grounding, and product boundary
- the biggest missing piece is first-class thread runtime state
- the next architectural move is not "more prompt tuning"
- it is promoting sessions into richer thread objects and separating retrieval planning from answer synthesis
