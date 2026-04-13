"use client";

import {
  Anchor,
  Badge,
  Card,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon
} from "@mantine/core";
import { IconExternalLink, IconRobot, IconUser } from "@tabler/icons-react";
import type { ContextBuilderPayload, SourceReference } from "@/lib/types";


type ChatMessageCardProps = {
  content: string;
  contextBuilder?: ContextBuilderPayload;
  role: "assistant" | "user";
  sources?: SourceReference[];
};

export function ChatMessageCard({
  content,
  contextBuilder,
  role,
  sources = []
}: ChatMessageCardProps) {
  const isAssistant = role === "assistant";

  return (
    <Card
      padding="lg"
      radius="lg"
      style={{
        background: isAssistant ? "var(--surface-0)" : "var(--surface-2)",
        border: `1px solid ${isAssistant ? "var(--line-1)" : "var(--line-2)"}`
      }}
    >
      <Stack gap="md">
        <Group justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon color={isAssistant ? "blue" : "gray"} radius="md" size={36} variant="light">
              {isAssistant ? <IconRobot size={18} /> : <IconUser size={18} />}
            </ThemeIcon>
            <Stack gap={0}>
              <Text fw={700} size="sm">
                {isAssistant ? "Assistant" : "You"}
              </Text>
              {isAssistant ? (
                <Text c="dimmed" size="xs">
                  Answer grounded in retrieved help content.
                </Text>
              ) : null}
            </Stack>
          </Group>

          {isAssistant && sources.length > 0 ? (
            <Badge color="blue" radius="md" variant="light">
              {sources.length} source{sources.length === 1 ? "" : "s"}
            </Badge>
          ) : null}
        </Group>

        <Text style={{ whiteSpace: "pre-wrap" }}>{content}</Text>

        {isAssistant && contextBuilder ? (
          <Paper
            p="md"
            radius="md"
            style={{
              background: "var(--surface-2)",
              border: "1px solid var(--line-1)"
            }}
          >
            <Stack gap="xs">
              <Group justify="space-between">
                <Text fw={700} size="sm">
                  Retrieval query
                </Text>
                <Badge
                  color={contextBuilder.used_memory ? "teal" : "gray"}
                  radius="md"
                  variant="light"
                >
                  {contextBuilder.used_memory ? "session context" : "direct"}
                </Badge>
              </Group>
              <Text size="sm">{contextBuilder.standalone_query}</Text>
              {contextBuilder.conversation_summary ? (
                <Text c="dimmed" size="sm">
                  {contextBuilder.conversation_summary}
                </Text>
              ) : null}
              {contextBuilder.carryover_entities.length > 0 ? (
                <Group gap="xs">
                  {contextBuilder.carryover_entities.map((entity) => (
                    <Badge color="gray" key={entity} radius="md" variant="light">
                      {entity}
                    </Badge>
                  ))}
                </Group>
              ) : null}
            </Stack>
          </Paper>
        ) : null}

        {isAssistant && sources.length > 0 ? (
          <Stack gap="xs">
            <Text c="dimmed" fw={700} size="sm">
              Sources
            </Text>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              {sources.map((source) => (
                <Card
                  key={source.source_id}
                  padding="md"
                  radius="md"
                  style={{
                    background: "var(--surface-0)",
                    border: "1px solid var(--line-1)"
                  }}
                >
                  <Stack gap={6}>
                    <Group justify="space-between">
                      <Badge color="blue" radius="md" variant="light">
                        {source.source_id}
                      </Badge>
                      <Badge color="gray" radius="md" variant="light">
                        {source.kind}
                      </Badge>
                    </Group>
                    <Text fw={700} size="sm">
                      {source.title}
                    </Text>
                    <Anchor
                      href={source.url}
                      rel="noreferrer"
                      size="sm"
                      target="_blank"
                    >
                      <Group gap={4}>
                        <span>Open source</span>
                        <IconExternalLink size={14} />
                      </Group>
                    </Anchor>
                  </Stack>
                </Card>
              ))}
            </SimpleGrid>
          </Stack>
        ) : null}
      </Stack>
    </Card>
  );
}
