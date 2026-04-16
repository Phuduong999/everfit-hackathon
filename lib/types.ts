export type MediaAsset = {
  kind: "image" | "video" | "embed" | string;
  url: string;
  block_index?: number;
  heading?: string;
  width?: number;
  height?: number;
  alt?: string;
  caption?: string;
  previewUrl?: string;
  thumbnailUrl?: string;
};

export type SourceReference = {
  source_id: string;
  title: string;
  url: string;
  kind: string;
  media_assets?: MediaAsset[];
};

export type ConversationTurn = {
  role: string;
  content: string;
};

export type ContextBuilderPayload = {
  session_id: string | null;
  current_query: string;
  standalone_query: string;
  conversation_summary: string;
  carryover_entities: string[];
  retrieval_hints: string[];
  used_memory: boolean;
  retrieval_planner?: {
    resolved_topic: string;
    is_topic_switch: boolean;
    refers_to_previous_topic: boolean;
    confidence: string;
    source: string;
    user_intent?: string;
    retrieval_facets?: string[];
  };
  turn_count: number;
  recent_turns: ConversationTurn[];
};

export type EvidenceGatePayload = {
  status: string;
  reason: string;
  source_count: number;
  seed_node_count: number;
};

export type ProductEvidenceNode = {
  id: string;
  label: string;
  kind: string;
  summary: string;
  content?: string;
  metadata: Record<string, unknown>;
};

export type BillingEvidencePayload = {
  ok: boolean;
  status: "sufficient" | "weak" | "missing" | "conflict" | string;
  query: string;
  claims: ProductEvidenceNode[];
  billing_sources: ProductEvidenceNode[];
  review_required: boolean;
  reason: string;
  error?: string;
};

export type CodexThreadPayload = {
  thread_id?: string;
  message_count?: number;
  summary?: string;
  last_user_message?: string;
  last_assistant_message?: string;
  last_context?: unknown;
  max_context_policy?: unknown;
  updated_at?: string;
};

export type RetrievalPayload = {
  seed_node_ids: string[];
  expanded_node_ids: string[];
  edge_count: number;
  context?: string;
};

export type AskResponse = {
  ok: boolean;
  query: string;
  session_id?: string | null;
  answer: string;
  top_k: number;
  hops: number;
  sources: SourceReference[];
  retrieval: RetrievalPayload;
  context_builder: ContextBuilderPayload;
  evidence_gate?: EvidenceGatePayload | null;
  billing_evidence?: BillingEvidencePayload | null;
  codex_thread?: CodexThreadPayload | null;
  prompt?: string;
};

export type RetrieveResponse = {
  ok: boolean;
  query: string;
  session_id?: string | null;
  top_k: number;
  hops: number;
  sources: SourceReference[];
  retrieval: RetrievalPayload;
  context_builder: ContextBuilderPayload;
  evidence_gate?: EvidenceGatePayload | null;
  billing_evidence?: BillingEvidencePayload | null;
  codex_thread?: CodexThreadPayload | null;
  prompt?: string;
};

export type GraphNode = {
  id: string;
  label: string;
  kind: string;
  summary: string;
  content?: string;
  metadata: Record<string, unknown>;
};

export type GraphEdge = {
  source: string;
  target: string;
  relation: string;
  summary?: string;
};

export type GraphDerivedStats = {
  nodeCount: number;
  edgeCount: number;
  kindCounts: Record<string, number>;
  relationCounts: Record<string, number>;
};

export type GraphPayload = {
  source: string;
  generated_at: string;
  stats: Record<string, unknown>;
  derived: GraphDerivedStats;
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type HealthPayload = {
  ok: boolean;
  service: string;
  graph_path: string;
  product_graph_path?: string | null;
  node_count: number;
  edge_count: number;
  product_node_count?: number;
  product_edge_count?: number;
  model: string;
  llm_base_url: string;
  active_session_count?: number;
  session_store_path?: string;
};
