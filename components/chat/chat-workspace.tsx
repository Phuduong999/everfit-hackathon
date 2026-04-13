"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  ThemeIcon
} from "@mantine/core";
import {
  IconArrowUpRight,
  IconMessage2,
  IconRefresh,
  IconTopologyStar3
} from "@tabler/icons-react";
import { ChatMessageCard } from "@/components/chat/chat-message-card";
import type {
  AskResponse,
  ContextBuilderPayload,
  SourceReference
} from "@/lib/types";


type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  content: string;
  contextBuilder?: ContextBuilderPayload;
  sources?: SourceReference[];
};

const sessionStorageKey = "everfit-swarm-chat-session-id";
const initialMessages: ChatMessage[] = [
  {
    id: "welcome",
    role: "assistant",
    content: "Ask about the Everfit Help Center or product workflows."
  }
];

const starterPrompts = [
  "How do I add a client?",
  "Summarize client management workflows.",
  "What can I do with public invite links?",
  "Explain the relationship between Client Features and Client Management."
];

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

export function ChatWorkspace() {
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const existingSessionId = window.localStorage.getItem(sessionStorageKey);
    if (existingSessionId) {
      setSessionId(existingSessionId);
      return;
    }

    const nextSessionId = createSessionId();
    window.localStorage.setItem(sessionStorageKey, nextSessionId);
    setSessionId(nextSessionId);
  }, []);

  const resetSession = () => {
    const nextSessionId = createSessionId();
    window.localStorage.setItem(sessionStorageKey, nextSessionId);
    setSessionId(nextSessionId);
    setMessages(initialMessages);
    setQuery("");
    setError(null);
  };

  const submitPrompt = async (rawPrompt: string) => {
    const trimmedPrompt = rawPrompt.trim();
    if (!trimmedPrompt) {
      return;
    }

    const activeSessionId = sessionId ?? createSessionId();
    if (sessionId === null) {
      window.localStorage.setItem(sessionStorageKey, activeSessionId);
      setSessionId(activeSessionId);
    }

    setError(null);
    setQuery("");

    const userMessage: ChatMessage = {
      id: `${Date.now()}-user`,
      role: "user",
      content: trimmedPrompt
    };

    setMessages((current) => [...current, userMessage]);

    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          query: trimmedPrompt,
          include_context: false,
          include_prompt: false,
          session_id: activeSessionId
        })
      });

      const payload = (await response.json()) as AskResponse & {
        error?: string;
      };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.error ?? "Unable to answer the request");
      }

      const assistantMessage: ChatMessage = {
        id: `${Date.now()}-assistant`,
        role: "assistant",
        content: payload.answer,
        contextBuilder: payload.context_builder,
        sources: payload.sources
      };

      startTransition(() => {
        setMessages((current) => [...current, assistantMessage]);
      });
    } catch (requestError) {
      const message =
        requestError instanceof Error
          ? requestError.message
          : "Unable to answer the request";

      setError(message);
    }
  };

  return (
    <Stack gap="lg">
      <Group align="flex-start" justify="space-between">
        <Stack gap={4}>
          <Text fw={700} size="xl">
            Ask Everfit
          </Text>
          <Text c="dimmed" size="sm">
            Grounded help-center answers with linked sources.
          </Text>
        </Stack>

        <Group gap="sm">
          <Badge color="gray" radius="md" variant="light">
            {sessionId ? `session ${sessionId.slice(0, 8)}` : "creating session"}
          </Badge>
          <Button
            leftSection={<IconRefresh size={16} />}
            onClick={resetSession}
            variant="default"
          >
            New session
          </Button>
          <Button
            component={Link}
            href={"/graph" as const}
            leftSection={<IconTopologyStar3 size={16} />}
            variant="default"
          >
            Open graph
          </Button>
        </Group>
      </Group>

      <SimpleGrid cols={{ base: 1, xl: 3 }} spacing="lg">
        <Stack gap="md" style={{ gridColumn: "span 2" }}>
          <Paper p="lg" radius="lg" style={panelStyle}>
            <Stack gap="md">
              <Group justify="space-between" wrap="nowrap">
                <Group align="flex-start" gap="sm" wrap="nowrap">
                  <ThemeIcon color="blue" radius="md" size={40} variant="light">
                    <IconMessage2 size={18} />
                  </ThemeIcon>
                  <Stack gap={2}>
                    <Text fw={700}>New question</Text>
                    <Text c="dimmed" size="sm">
                      Follow-ups stay in the same browser session.
                    </Text>
                  </Stack>
                </Group>
                <Text c="dimmed" size="sm">
                  Cmd/Ctrl + Enter
                </Text>
              </Group>

              <Textarea
                autosize
                maxRows={8}
                minRows={4}
                onChange={(event) => setQuery(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                    event.preventDefault();
                    void submitPrompt(query);
                  }
                }}
                placeholder="Ask about workflows, product features, client management, or collections..."
                styles={inputStyles}
                value={query}
              />

              <Group justify="flex-end">
                <Button
                  disabled={isPending || sessionId === null}
                  leftSection={
                    isPending ? <Loader color="white" size={16} /> : <IconArrowUpRight size={16} />
                  }
                  onClick={() => void submitPrompt(query)}
                >
                  Ask Everfit
                </Button>
              </Group>

              {error ? <Alert color="red">{error}</Alert> : null}
            </Stack>
          </Paper>

          <Stack gap="md">
            {messages.map((message) => (
              <ChatMessageCard
                key={message.id}
                content={message.content}
                contextBuilder={message.contextBuilder}
                role={message.role}
                sources={message.sources}
              />
            ))}
          </Stack>
        </Stack>

        <Stack gap="md">
          <Card padding="lg" radius="lg" style={panelStyle}>
            <Stack gap="sm">
              <Text fw={700}>Starter prompts</Text>
              <Text c="dimmed" size="sm">
                Quick ways to probe the help corpus.
              </Text>
              {starterPrompts.map((prompt) => (
                <Button
                  justify="space-between"
                  key={prompt}
                  onClick={() => void submitPrompt(prompt)}
                  rightSection={<IconArrowUpRight size={16} />}
                  variant="default"
                >
                  {prompt}
                </Button>
              ))}
            </Stack>
          </Card>

          <Card padding="lg" radius="lg" style={panelStyle}>
            <Stack gap="sm">
              <Text fw={700}>Session memory</Text>
              <Text c="dimmed" size="sm">
                Follow-up questions reuse the current session before retrieval.
              </Text>
              <Badge color="blue" radius="md" variant="light">
                {sessionId ? `active ${sessionId.slice(0, 8)}` : "starting session"}
              </Badge>
            </Stack>
          </Card>
        </Stack>
      </SimpleGrid>
    </Stack>
  );
}

function createSessionId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `session-${Date.now()}`;
}
