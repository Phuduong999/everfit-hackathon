# Everfit Product Knowledge Graph

## Intent

The product graph is the entitlement-aware layer for CS and Product Q&A.
It is separate from the raw Help Center document graph because support articles
explain workflows, while pricing, package, add-on, quota, and permission claims
need stronger evidence.

## Architecture

```mermaid
flowchart TD
    Help["Help Center crawl<br/>data/everfit_help_graph.json"]
    Pricing["Pricing + entitlement seed<br/>data/everfit_entitlement_seed.json"]
    Official["Official everfit.io crawl<br/>best effort; WAF may block local HTML fetch"]

    Help --> Builder["codex_swarm.product_graph"]
    Pricing --> Builder
    Official --> Builder

    Builder --> Graph["data/everfit_product_graph.json"]

    Ask["User question"] --> Planner["Conversation planner"]
    Planner --> DocVault["Help Center SwarmVault"]
    Planner --> ProductIntent{"Billing/package/limit intent?"}
    ProductIntent -->|yes| ProductVault["Product dependency SwarmVault"]
    ProductIntent -->|no| DocVault

    DocVault --> Gate["Evidence gate"]
    ProductVault --> Gate
    Gate --> Answer["Grounded answer with citations"]
    Gate --> Refuse["Insufficient entitlement evidence"]
```

## Evidence Rule

If the user asks about pricing, packages, plans, add-ons, billing, seats, slots,
quotas, or limits, the agent must retrieve pricing, billing article, or internal
entitlement evidence before answering. Help Center workflow evidence alone is
not enough to make a billing claim.

The first public entitlement seed is stored in:

- `data/everfit_entitlement_seed.json`

The generated graph is stored in:

- `data/everfit_product_graph.json`

## Current Node Kinds

- `source_doc`: official source page or seeded source record.
- `feature`: product feature such as Autoflow, Payment Packages, Zapier Integration, Workout Visibility.
- `entitlement`: plan, package, add-on, or usage tier.
- `permission`: role or access concept.
- `surface`: coach web app, client app, workspace settings, Stripe, Zapier.
- `limit`: extracted quota or limit claim.
- `evidence_fact`: source-backed structured claim.

## Current Edge Types

- `documents_feature`
- `documents_entitlement`
- `documents_permission`
- `documents_surface`
- `has_billing_fact`
- `has_dependency_fact`
- `references_entitlement`
- `references_permission`
- `references_surface`
- `states_limit`
- `supported_by`

## Operating Notes

Local `urllib` crawls to `https://everfit.io/pricing/` can receive an AWS WAF
challenge with an empty body. That is why pricing and package facts are seeded
as a small reviewable entitlement matrix instead of copied from the full HTML
page. The crawler still supports official page crawling when the response body
is available.

To regenerate:

```bash
bun run ingest:product-graph
```

After changing entitlement facts, rerun the graph ingest and then run:

```bash
/opt/homebrew/bin/python3.13 -m py_compile codex_swarm/product_graph.py codex_swarm/agent.py codex_swarm/api.py codex_swarm/cli.py
bun run typecheck
```
