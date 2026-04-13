"use client";

import {
  Accordion,
  Anchor,
  Badge,
  Divider,
  Drawer,
  Group,
  List,
  ScrollArea,
  Stack,
  Text
} from "@mantine/core";
import { IconExternalLink, IconLink } from "@tabler/icons-react";
import type { GraphEdge, GraphNode } from "@/lib/types";


type RelationshipItem = {
  edge: GraphEdge;
  relatedNode: GraphNode | undefined;
};

type NodeDetailDrawerProps = {
  node: GraphNode | null;
  onClose: () => void;
  onOpenNode: (nodeId: string) => void;
  opened: boolean;
  relationships: RelationshipItem[];
};

export function NodeDetailDrawer({
  node,
  onClose,
  onOpenNode,
  opened,
  relationships
}: NodeDetailDrawerProps) {
  return (
    <Drawer
      onClose={onClose}
      opened={opened}
      padding="lg"
      position="right"
      radius="md"
      scrollAreaComponent={ScrollArea.Autosize}
      size="md"
      styles={{
        content: {
          background: "var(--surface-0)"
        },
        header: {
          background: "var(--surface-0)",
          borderBottom: "1px solid var(--line-1)"
        }
      }}
      title={
        <Stack gap={4}>
          <Group gap="xs">
            <Text fw={800}>{node?.label ?? "Node details"}</Text>
            {node ? (
              <Badge color="blue" radius="md" variant="light">
                {node.kind}
              </Badge>
            ) : null}
          </Group>
          {node ? <Text c="dimmed" size="sm">{node.id}</Text> : null}
        </Stack>
      }
    >
      {node ? (
        <Stack gap="lg">
          <Text>{node.summary}</Text>

          <Accordion defaultValue={["metadata", "relationships"]} multiple>
            <Accordion.Item value="metadata">
              <Accordion.Control>Metadata</Accordion.Control>
              <Accordion.Panel>
                <Stack gap="xs">
                  {Object.entries(node.metadata).length === 0 ? (
                    <Text c="dimmed" size="sm">
                      No metadata attached to this node.
                    </Text>
                  ) : null}

                  {Object.entries(node.metadata).map(([key, value]) => {
                    const renderedValue =
                      typeof value === "string" ? value : JSON.stringify(value);
                    const isUrl = typeof value === "string" && value.startsWith("http");

                    return (
                      <Stack gap={2} key={key}>
                        <Text c="dimmed" fw={700} size="xs" tt="uppercase">
                          {key}
                        </Text>
                        {isUrl ? (
                          <Anchor href={renderedValue} rel="noreferrer" target="_blank">
                            <Group gap={4}>
                              <span>{renderedValue}</span>
                              <IconExternalLink size={14} />
                            </Group>
                          </Anchor>
                        ) : (
                          <Text size="sm">{renderedValue}</Text>
                        )}
                        <Divider />
                      </Stack>
                    );
                  })}
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>

            <Accordion.Item value="relationships">
              <Accordion.Control>
                Relationships ({relationships.length})
              </Accordion.Control>
              <Accordion.Panel>
                {relationships.length === 0 ? (
                  <Text c="dimmed" size="sm">
                    No connected edges for this node.
                  </Text>
                ) : (
                  <List spacing="sm">
                    {relationships.map(({ edge, relatedNode }) => (
                      <List.Item
                        key={`${edge.source}-${edge.target}-${edge.relation}`}
                        icon={<IconLink size={14} />}
                      >
                        <Stack gap={4}>
                          <Group gap="xs">
                            <Badge color="gray" radius="md" variant="light">
                              {edge.relation}
                            </Badge>
                            {relatedNode ? (
                              <Anchor
                                component="button"
                                onClick={() => onOpenNode(relatedNode.id)}
                                size="sm"
                              >
                                {relatedNode.label}
                              </Anchor>
                            ) : (
                              <Text size="sm">{edge.source === node.id ? edge.target : edge.source}</Text>
                            )}
                          </Group>
                          {edge.summary ? (
                            <Text c="dimmed" size="sm">
                              {edge.summary}
                            </Text>
                          ) : null}
                        </Stack>
                      </List.Item>
                    ))}
                  </List>
                )}
              </Accordion.Panel>
            </Accordion.Item>

            <Accordion.Item value="content">
              <Accordion.Control>Content excerpt</Accordion.Control>
              <Accordion.Panel>
                {node.content ? (
                  <Text style={{ whiteSpace: "pre-wrap" }}>{node.content}</Text>
                ) : (
                  <Text c="dimmed" size="sm">
                    No long-form content stored for this node.
                  </Text>
                )}
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        </Stack>
      ) : (
        <Text c="dimmed">Select a node on the graph to inspect it.</Text>
      )}
    </Drawer>
  );
}
