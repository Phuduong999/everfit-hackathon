"use client";

import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { getNodeVisual, truncateLabel } from "@/lib/graph-utils";
import type { GraphEdge, GraphNode } from "@/lib/types";

type GraphCanvasProps = {
  edges: GraphEdge[];
  loading?: boolean;
  nodes: GraphNode[];
  onSelectNode: (nodeId: string) => void;
  selectedNodeId: string | null;
};

export function GraphCanvas({
  edges,
  loading = false,
  nodes,
  onSelectNode,
  selectedNodeId
}: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const networkRef = useRef<{
    destroy: () => void;
    fit: (options?: Record<string, unknown>) => void;
    focus: (nodeId: string, options?: Record<string, unknown>) => void;
    selectNodes: (nodeIds: string[]) => void;
  } | null>(null);

  useEffect(() => {
    if (!containerRef.current || loading) {
      return;
    }

    let disposed = false;

    const drawNetwork = async () => {
      const { Network } = await import("vis-network/standalone");

      if (!containerRef.current || disposed) {
        return;
      }

      const networkNodes = nodes.map((node) => {
        const visual = getNodeVisual(node);
        return {
          id: node.id,
          label: truncateLabel(node.label),
          title: `${node.label}\n\n${node.summary}`,
          color: {
            background: visual.background,
            border: visual.border,
            highlight: {
              background: visual.background,
              border: "#0f172a"
            }
          },
          font: {
            color: visual.color,
            face: "var(--font-sans)"
          },
          mass: node.kind === "knowledge_source" ? 3 : 1,
          shape: node.kind === "knowledge_source" ? "hexagon" : "dot",
          size: node.kind === "knowledge_source" ? 28 : node.kind === "help_collection" ? 20 : 14
        };
      });

      const networkEdges = edges.map((edge, index) => ({
        arrows: "to",
        color: {
          color: "rgba(100, 116, 139, 0.26)",
          highlight: "#18181b"
        },
        from: edge.source,
        id: `${edge.source}-${edge.target}-${edge.relation}-${index}`,
        smooth: {
          enabled: true,
          roundness: 0.24,
          type: "dynamic"
        },
        title: `${edge.relation}${edge.summary ? `\n\n${edge.summary}` : ""}`,
        to: edge.target,
        width: edge.relation === "contains" ? 1.4 : 1
      }));

      const network = new Network(
        containerRef.current,
        {
          edges: networkEdges,
          nodes: networkNodes
        },
        {
          autoResize: true,
          interaction: {
            hover: true,
            multiselect: false
          },
          layout: {
            improvedLayout: true
          },
          nodes: {
            borderWidth: 1.5,
            borderWidthSelected: 3
          },
          physics: {
            adaptiveTimestep: true,
            barnesHut: {
              avoidOverlap: 0.4,
              damping: 0.16,
              gravitationalConstant: -8200,
              springLength: 150,
              springConstant: 0.03
            },
            stabilization: {
              enabled: true,
              fit: true,
              iterations: 220
            }
          }
        }
      );

      network.on("click", (params: { nodes: string[] }) => {
        const clickedNodeId = params.nodes[0];
        if (clickedNodeId) {
          onSelectNode(clickedNodeId);
        }
      });

      networkRef.current = network as typeof networkRef.current;

      if (selectedNodeId) {
        network.selectNodes([selectedNodeId]);
        network.focus(selectedNodeId, {
          animation: {
            duration: 500,
            easingFunction: "easeInOutQuad"
          },
          scale: 1.15
        });
      } else {
        network.fit({
          animation: {
            duration: 500,
            easingFunction: "easeInOutQuad"
          }
        });
      }
    };

    void drawNetwork();

    return () => {
      disposed = true;
      networkRef.current?.destroy();
      networkRef.current = null;
    };
  }, [edges, loading, nodes, onSelectNode, selectedNodeId]);

  useEffect(() => {
    if (!networkRef.current) {
      return;
    }

    if (selectedNodeId) {
      networkRef.current.selectNodes([selectedNodeId]);
      networkRef.current.focus(selectedNodeId, {
        animation: {
          duration: 450,
          easingFunction: "easeInOutQuad"
        },
        scale: 1.15
      });
      return;
    }

    networkRef.current.selectNodes([]);
  }, [selectedNodeId]);

  return (
    <div className="relative overflow-hidden rounded-xl border bg-card">
      <div ref={containerRef} className="h-[680px] w-full" />
      {loading ? (
        <div className="absolute inset-0 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : null}
      {!loading && nodes.length === 0 ? (
        <div className="absolute inset-0 flex items-center justify-center bg-background/90 text-sm text-muted-foreground">
          No nodes match the current filters.
        </div>
      ) : null}
    </div>
  );
}
