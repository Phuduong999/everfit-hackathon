"use client";

import { useEffect, useState } from "react";
import { Badge, Group, Skeleton, Stack, Text } from "@mantine/core";
import { IconPlugConnected, IconPlugConnectedX } from "@tabler/icons-react";
import type { HealthPayload } from "@/lib/types";


export function ConnectionIndicator() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const fetchHealth = async () => {
      try {
        const response = await fetch("/api/health", {
          cache: "no-store"
        });
        const payload = (await response.json()) as HealthPayload & {
          error?: string;
        };

        if (!active) {
          return;
        }

        if (!response.ok || !payload.ok) {
          setError(payload.error ?? "Backend unavailable");
          setHealth(null);
          return;
        }

        setHealth(payload);
        setError(null);
      } catch (requestError) {
        if (!active) {
          return;
        }

        setHealth(null);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Backend unavailable"
        );
      }
    };

    void fetchHealth();
    const interval = window.setInterval(fetchHealth, 15000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  if (!health && !error) {
    return <Skeleton height={38} radius="md" width={150} />;
  }

  if (error) {
    return (
      <Badge
        color="red"
        leftSection={<IconPlugConnectedX size={14} />}
        radius="md"
        variant="light"
      >
        API offline
      </Badge>
    );
  }

  return (
    <Group
      gap="sm"
      px="sm"
      py={6}
      style={{
        background: "var(--surface-0)",
        border: "1px solid var(--line-1)",
        borderRadius: 12
      }}
      wrap="nowrap"
    >
      <Badge
        color="teal"
        leftSection={<IconPlugConnected size={14} />}
        radius="md"
        variant="light"
      >
        Live
      </Badge>
      <Stack gap={0} visibleFrom="md">
        <Text fw={600} size="sm">
          {health?.model}
        </Text>
        <Text c="dimmed" size="xs">
          {health?.node_count} nodes
        </Text>
      </Stack>
    </Group>
  );
}
