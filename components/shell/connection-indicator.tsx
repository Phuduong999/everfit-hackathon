"use client";

import { useEffect, useState } from "react";
import { PlugZap, Unplug } from "lucide-react";
import type { HealthPayload } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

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
    return <Skeleton className="h-9 w-28 rounded-lg" />;
  }

  if (error) {
    return (
      <div className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
        <Unplug className="size-4" />
        <span>API offline</span>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-3 rounded-lg border bg-background px-3 py-2">
      <Badge className="gap-1" variant="secondary">
        <PlugZap className="size-3" />
        Live
      </Badge>
      <div className="hidden sm:block">
        <p className="text-xs font-medium leading-none">{health?.model}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {health?.node_count} nodes
        </p>
      </div>
    </div>
  );
}
