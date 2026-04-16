import fs from "node:fs";
import { maxGraphResults, productGraphPath } from "./config";
import type {
  BillingEvidenceResult,
  ProductGraphEdge,
  ProductGraphNode,
  ProductGraphPayload,
  ProductGraphSearchResult,
} from "./types";

const billingSourceTypes = new Set([
  "pricing",
  "billing_article",
  "internal_entitlement",
]);

let graphCache: ProductGraphPayload | null = null;

function loadProductGraph() {
  if (graphCache) {
    return graphCache;
  }
  const raw = fs.readFileSync(productGraphPath, "utf-8");
  graphCache = JSON.parse(raw) as ProductGraphPayload;
  return graphCache;
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function queryTerms(query: string) {
  return normalize(query)
    .split(/\s+/)
    .filter((term) => term.length > 2)
    .filter(
      (term) =>
        !new Set([
          "the",
          "and",
          "for",
          "with",
          "what",
          "how",
          "need",
          "needs",
          "everfit",
        ]).has(term),
    );
}

function nodeText(node: ProductGraphNode) {
  return normalize(
    [
      node.label,
      node.kind,
      node.summary,
      node.content ?? "",
      JSON.stringify(node.metadata ?? {}),
    ].join(" "),
  );
}

function scoreNode(node: ProductGraphNode, terms: string[]) {
  const text = nodeText(node);
  let score = 0;
  for (const term of terms) {
    if (text.includes(term)) {
      score += node.label.toLowerCase().includes(term) ? 6 : 2;
    }
  }
  const sourceType = String(node.metadata.source_type ?? "");
  const factType = String(node.metadata.fact_type ?? "");
  if (billingSourceTypes.has(sourceType)) {
    score += 4;
  }
  if (factType === "billing" || factType === "limit") {
    score += 3;
  }
  if (node.kind === "feature" || node.kind === "entitlement") {
    score += 1;
  }
  return score;
}

function topByKind(nodes: ProductGraphNode[], kind: string, terms: string[], limit: number) {
  return nodes
    .map((node) => ({ node, score: scoreNode(node, terms) }))
    .filter(({ node, score }) => node.kind === kind && score > 0)
    .sort((a, b) => b.score - a.score || a.node.label.localeCompare(b.node.label))
    .slice(0, limit)
    .map(({ node }) => node);
}

function relatedEdges(edges: ProductGraphEdge[], nodes: ProductGraphNode[]) {
  const ids = new Set(nodes.map((node) => node.id));
  return edges.filter((edge) => ids.has(edge.source) || ids.has(edge.target)).slice(0, 80);
}

function sourceDocsForFacts(graph: ProductGraphPayload, facts: ProductGraphNode[]) {
  const sourceIds = new Set(
    facts
      .map((fact) => String(fact.metadata.source_doc_id ?? ""))
      .filter((sourceId) => sourceId.length > 0),
  );
  return graph.nodes.filter((node) => sourceIds.has(node.id));
}

export function queryProductGraph(query: string, limit = maxGraphResults): ProductGraphSearchResult {
  const graph = loadProductGraph();
  const terms = queryTerms(query);
  const evidenceFacts = topByKind(graph.nodes, "evidence_fact", terms, limit);
  const sourceDocuments = sourceDocsForFacts(graph, evidenceFacts);
  const selectedNodes = [
    ...topByKind(graph.nodes, "feature", terms, limit),
    ...topByKind(graph.nodes, "entitlement", terms, limit),
    ...topByKind(graph.nodes, "limit", terms, limit),
    ...topByKind(graph.nodes, "permission", terms, limit),
    ...evidenceFacts,
    ...sourceDocuments,
  ];

  return {
    query,
    features: selectedNodes.filter((node) => node.kind === "feature"),
    entitlements: selectedNodes.filter((node) => node.kind === "entitlement"),
    limits: selectedNodes.filter((node) => node.kind === "limit"),
    permissions: selectedNodes.filter((node) => node.kind === "permission"),
    evidenceFacts,
    sourceDocuments,
    relatedEdges: relatedEdges(graph.edges, selectedNodes),
  };
}

export function checkBillingEvidence(question: string, featureId?: string): BillingEvidenceResult {
  const graph = loadProductGraph();
  const query = [question, featureId ?? "", "pricing billing add-on package limit quota"]
    .filter(Boolean)
    .join(" ");
  const search = queryProductGraph(query, maxGraphResults * 2);
  const claims = search.evidenceFacts.filter((fact) => {
    const factType = String(fact.metadata.fact_type ?? "");
    const sourceType = String(fact.metadata.source_type ?? "");
    const sourceDocId = String(fact.metadata.source_doc_id ?? "");
    const featureMatches =
      !featureId ||
      fact.id === featureId ||
      graph.edges.some(
        (edge) =>
          edge.source === featureId &&
          edge.target === fact.id &&
          (edge.relation === "has_billing_fact" || edge.relation === "has_dependency_fact"),
      );
    return (
      featureMatches &&
      (factType === "billing" || factType === "limit") &&
      (billingSourceTypes.has(sourceType) ||
        graph.nodes.some(
          (node) =>
            node.id === sourceDocId &&
            billingSourceTypes.has(String(node.metadata.source_type ?? "")),
        ))
    );
  });
  const billingSourceIds = new Set(
    claims.map((claim) => String(claim.metadata.source_doc_id ?? "")).filter(Boolean),
  );
  const billingSources = graph.nodes.filter((node) => billingSourceIds.has(node.id));
  const reviewRequired = claims.some((claim) => claim.metadata.review_status === "needs_review");

  if (claims.length === 0) {
    return {
      status: "missing",
      query: question,
      claims: [],
      billingSources: [],
      reviewRequired: true,
      reason:
        "No pricing, billing-article, or internal entitlement evidence matched the billing/package/limit question.",
    };
  }

  return {
    status: reviewRequired ? "weak" : "sufficient",
    query: question,
    claims,
    billingSources,
    reviewRequired,
    reason: reviewRequired
      ? "Billing evidence was found, but at least one claim still needs review."
      : "Billing evidence was found from an accepted entitlement source.",
  };
}
