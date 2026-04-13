import type { GraphEdge, GraphNode } from "@/lib/types";

export const nodeKindPalette: Record<
  string,
  { color: string; background: string; border: string }
> = {
  help_article: {
    color: "#0f172a",
    background: "#dbeafe",
    border: "#2563eb"
  },
  help_collection: {
    color: "#3f2d10",
    background: "#fef3c7",
    border: "#d97706"
  },
  knowledge_source: {
    color: "#ffffff",
    background: "#0f172a",
    border: "#38bdf8"
  }
};

export function getNodeVisual(node: GraphNode) {
  return (
    nodeKindPalette[node.kind] ?? {
      color: "#111827",
      background: "#e5e7eb",
      border: "#6b7280"
    }
  );
}

export function truncateLabel(label: string, maxLength = 28) {
  if (label.length <= maxLength) {
    return label;
  }

  return `${label.slice(0, maxLength - 1)}…`;
}

export function matchesNode(node: GraphNode, query: string, activeKinds: string[]) {
  const normalizedQuery = query.trim().toLowerCase();
  const haystack = [
    node.label,
    node.summary,
    node.kind,
    node.content ?? "",
    JSON.stringify(node.metadata)
  ]
    .join(" ")
    .toLowerCase();

  const kindMatches = activeKinds.length === 0 || activeKinds.includes(node.kind);
  const queryMatches = normalizedQuery === "" || haystack.includes(normalizedQuery);

  return kindMatches && queryMatches;
}

export function collectNeighborIds(nodeId: string, edges: GraphEdge[]) {
  const neighborIds = new Set<string>();

  for (const edge of edges) {
    if (edge.source === nodeId) {
      neighborIds.add(edge.target);
    }

    if (edge.target === nodeId) {
      neighborIds.add(edge.source);
    }
  }

  return neighborIds;
}

export function buildVisibleGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  query: string,
  activeKinds: string[]
) {
  const matchedNodeIds = new Set<string>();

  for (const node of nodes) {
    if (matchesNode(node, query, activeKinds)) {
      matchedNodeIds.add(node.id);
    }
  }

  const shouldExpand =
    query.trim().length > 0 || activeKinds.length > 0;

  if (!shouldExpand) {
    return {
      nodes,
      edges
    };
  }

  const visibleNodeIds = new Set<string>(matchedNodeIds);
  for (const edge of edges) {
    if (matchedNodeIds.has(edge.source) || matchedNodeIds.has(edge.target)) {
      visibleNodeIds.add(edge.source);
      visibleNodeIds.add(edge.target);
    }
  }

  return {
    nodes: nodes.filter((node) => visibleNodeIds.has(node.id)),
    edges: edges.filter(
      (edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)
    )
  };
}
