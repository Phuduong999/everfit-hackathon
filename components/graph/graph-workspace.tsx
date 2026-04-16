"use client";

import { useDeferredValue, useEffect, useState } from "react";
import { Loader2, RefreshCw, Search } from "lucide-react";
import { GraphCanvas } from "@/components/graph/graph-canvas";
import { NodeDetailDrawer } from "@/components/graph/node-detail-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { buildVisibleGraph, collectNeighborIds } from "@/lib/graph-utils";
import type { GraphPayload } from "@/lib/types";

export function GraphWorkspace() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeKinds, setActiveKinds] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const deferredSearch = useDeferredValue(search);

  const refreshGraph = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/graph", {
        cache: "no-store"
      });
      const payload = (await response.json()) as GraphPayload & {
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to load graph");
      }

      setGraph(payload);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : "Unable to load graph"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshGraph();
  }, []);

  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];
  const visibleGraph = buildVisibleGraph(nodes, edges, deferredSearch, activeKinds);
  const selectedNode =
    selectedNodeId === null
      ? null
      : nodes.find((node) => node.id === selectedNodeId) ?? null;

  const selectedRelationships =
    selectedNode === null
      ? []
      : edges
          .filter(
            (edge) =>
              edge.source === selectedNode.id || edge.target === selectedNode.id
          )
          .map((edge) => ({
            edge,
            relatedNode: nodes.find((node) =>
              node.id === (edge.source === selectedNode.id ? edge.target : edge.source)
            )
          }));

  const selectedNeighborCount =
    selectedNode === null ? 0 : collectNeighborIds(selectedNode.id, edges).size;

  const kindOptions = Object.entries(graph?.derived.kindCounts ?? {});

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Knowledge graph</h1>
          <p className="text-sm text-muted-foreground">
            Inspect the relationships behind the grounded answers.
          </p>
        </div>
        <Button onClick={() => void refreshGraph()} variant="outline">
          <RefreshCw className="size-4" />
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Nodes" value={graph?.derived.nodeCount ?? 0} />
        <StatCard label="Edges" value={graph?.derived.edgeCount ?? 0} />
        <StatCard label="Neighbors" value={selectedNeighborCount} />
      </div>

      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>Filters</CardTitle>
          <CardDescription>
            Search labels, summaries, or metadata, then toggle node kinds.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder="Search labels, summaries, or metadata"
              value={search}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {kindOptions.map(([kind, count]) => {
              const active = activeKinds.includes(kind);
              return (
                <Button
                  key={kind}
                  onClick={() => {
                    setActiveKinds((current) =>
                      current.includes(kind)
                        ? current.filter((value) => value !== kind)
                        : [...current, kind]
                    );
                  }}
                  variant={active ? "secondary" : "outline"}
                >
                  {kind}
                  <Badge className="ml-1" variant={active ? "default" : "outline"}>
                    {count}
                  </Badge>
                </Button>
              );
            })}
            {activeKinds.length > 0 ? (
              <Button onClick={() => setActiveKinds([])} variant="ghost">
                Clear filters
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </div>
      ) : null}

      <GraphCanvas
        edges={visibleGraph.edges}
        loading={loading}
        nodes={visibleGraph.nodes}
        onSelectNode={(nodeId) => setSelectedNodeId(nodeId)}
        selectedNodeId={selectedNodeId}
      />

      {loading ? (
        <div className="flex justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : null}

      <NodeDetailDrawer
        node={selectedNode}
        onClose={() => setSelectedNodeId(null)}
        onOpenNode={(nodeId) => setSelectedNodeId(nodeId)}
        opened={selectedNode !== null}
        relationships={selectedRelationships}
      />
    </div>
  );
}

function StatCard({
  label,
  value
}: {
  label: string;
  value: number;
}) {
  return (
    <Card className="shadow-none">
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl">{value.toLocaleString()}</CardTitle>
      </CardHeader>
    </Card>
  );
}
