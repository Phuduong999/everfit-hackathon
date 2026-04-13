export type SourceReference = {
  source_id: string;
  title: string;
  url: string;
  kind: string;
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
  turn_count: number;
  recent_turns: ConversationTurn[];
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
  node_count: number;
  edge_count: number;
  model: string;
  llm_base_url: string;
  active_session_count?: number;
  session_store_path?: string;
};
