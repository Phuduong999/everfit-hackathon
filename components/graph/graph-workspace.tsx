"use client";

import { useDeferredValue, useEffect, useState } from "react";
import {
  ActionIcon,
  Alert,
  Group,
  Loader,
  MultiSelect,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput
} from "@mantine/core";
import { IconRefresh, IconSearch, IconTopologyFull } from "@tabler/icons-react";
import { GraphCanvas } from "@/components/graph/graph-canvas";
import { NodeDetailDrawer } from "@/components/graph/node-detail-drawer";
import { buildVisibleGraph, collectNeighborIds } from "@/lib/graph-utils";
import type { GraphEdge, GraphNode, GraphPayload } from "@/lib/types";


const panelStyle = {
  background: "var(--surface-0)",
  border: "1px solid var(--line-1)"
};

const inputStyles = {
  input: {
    background: "var(--surface-0)",
    border: "1px solid var(--line-1)"
  }
};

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

  const kindOptions = Object.entries(graph?.derived.kindCounts ?? {}).map(
    ([kind, count]) => ({
      label: `${kind} (${count})`,
      value: kind
    })
  );

  return (
    <>
      <Stack gap="lg">
        <Group justify="space-between">
          <Stack gap={4}>
            <Text fw={700} size="xl">
              Knowledge graph
            </Text>
            <Text c="dimmed" size="sm">
              Inspect the relationships behind the grounded answers.
            </Text>
          </Stack>
          <ActionIcon
            aria-label="Refresh graph"
            color="blue"
            onClick={() => void refreshGraph()}
            size="lg"
            variant="light"
          >
            <IconRefresh size={18} />
          </ActionIcon>
        </Group>

        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
          <StatCard label="Nodes" value={graph?.derived.nodeCount ?? 0} />
          <StatCard label="Edges" value={graph?.derived.edgeCount ?? 0} />
          <StatCard label="Neighbors" value={selectedNeighborCount} />
        </SimpleGrid>

        <Paper p="lg" radius="lg" style={panelStyle}>
          <Stack gap="md">
            <Stack gap={2}>
              <Text fw={700}>Filters</Text>
              <Text c="dimmed" size="sm">
                Search labels, summaries, or metadata, then click a node to inspect it.
              </Text>
            </Stack>

            <SimpleGrid cols={{ base: 1, md: 2 }}>
              <TextInput
                leftSection={<IconSearch size={16} />}
                onChange={(event) => setSearch(event.currentTarget.value)}
                placeholder="Search labels, summaries, or metadata"
                styles={inputStyles}
                value={search}
              />
              <MultiSelect
                clearable
                data={kindOptions}
                onChange={setActiveKinds}
                placeholder="Filter by kind"
                styles={inputStyles}
                value={activeKinds}
              />
            </SimpleGrid>
          </Stack>
        </Paper>

        {error ? <Alert color="red">{error}</Alert> : null}

        <GraphCanvas
          edges={visibleGraph.edges}
          loading={loading}
          nodes={visibleGraph.nodes}
          onSelectNode={(nodeId) => setSelectedNodeId(nodeId)}
          selectedNodeId={selectedNodeId}
        />

        {loading ? (
          <Group justify="center">
            <Loader color="blue" />
          </Group>
        ) : null}
      </Stack>

      <NodeDetailDrawer
        node={selectedNode}
        onClose={() => setSelectedNodeId(null)}
        onOpenNode={(nodeId) => setSelectedNodeId(nodeId)}
        opened={selectedNode !== null}
        relationships={selectedRelationships}
      />
    </>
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
    <Paper p="lg" radius="lg" style={panelStyle}>
      <Group justify="space-between" wrap="nowrap">
        <Stack gap={2}>
          <Text c="dimmed" fw={700} size="xs" tt="uppercase">
            {label}
          </Text>
          <Text fw={800} size="xl">
            {value.toLocaleString()}
          </Text>
        </Stack>
        <ActionIcon color="blue" size="xl" variant="light">
          <IconTopologyFull size={20} />
        </ActionIcon>
      </Group>
    </Paper>
  );
}
