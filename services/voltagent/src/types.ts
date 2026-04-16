export type SourceReference = {
  source_id: string;
  title: string;
  url: string;
  kind: string;
};

export type EvidenceGatePayload = {
  status: string;
  reason: string;
  source_count: number;
  seed_node_count: number;
};

export type RetrieveResponse = {
  ok: boolean;
  query: string;
  session_id?: string | null;
  top_k: number;
  hops: number;
  sources: SourceReference[];
  retrieval?: {
    seed_node_ids: string[];
    expanded_node_ids: string[];
    edge_count: number;
    context?: string;
  };
  context_builder?: unknown;
  evidence_gate?: EvidenceGatePayload | null;
  error?: string;
};

export type AskResponse = RetrieveResponse & {
  answer?: string;
  codex_thread?: unknown;
  prompt?: string;
};

export type ProductGraphNode = {
  id: string;
  label: string;
  kind: string;
  summary: string;
  content?: string;
  metadata: Record<string, unknown>;
};

export type ProductGraphEdge = {
  source: string;
  target: string;
  relation: string;
  summary?: string;
};

export type ProductGraphPayload = {
  source: string;
  generated_at: string;
  stats?: Record<string, unknown>;
  nodes: ProductGraphNode[];
  edges: ProductGraphEdge[];
};

export type ProductGraphSearchResult = {
  query: string;
  features: ProductGraphNode[];
  entitlements: ProductGraphNode[];
  limits: ProductGraphNode[];
  permissions: ProductGraphNode[];
  evidenceFacts: ProductGraphNode[];
  sourceDocuments: ProductGraphNode[];
  relatedEdges: ProductGraphEdge[];
};

export type BillingEvidenceStatus = "sufficient" | "weak" | "missing" | "conflict";

export type BillingEvidenceResult = {
  status: BillingEvidenceStatus;
  query: string;
  claims: ProductGraphNode[];
  billingSources: ProductGraphNode[];
  reviewRequired: boolean;
  reason: string;
};
