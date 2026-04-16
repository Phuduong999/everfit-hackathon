"use client";

import { ExternalLink, Link2 } from "lucide-react";
import type { GraphEdge, GraphNode } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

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
    <Sheet
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
      open={opened}
    >
      <SheetContent className="w-full max-w-xl p-0" side="right">
        <SheetHeader className="border-b px-6 py-4 text-left">
          <div className="flex items-center gap-2">
            <SheetTitle>{node?.label ?? "Node details"}</SheetTitle>
            {node ? <Badge variant="outline">{node.kind}</Badge> : null}
          </div>
          <SheetDescription>{node?.id ?? "Select a node to inspect it."}</SheetDescription>
        </SheetHeader>

        {node ? (
          <div className="space-y-6 overflow-y-auto px-6 py-5">
            <section className="space-y-2">
              <h3 className="text-sm font-medium">Summary</h3>
              <p className="text-sm leading-6 text-muted-foreground">{node.summary}</p>
            </section>

            <Separator />

            <section className="space-y-3">
              <h3 className="text-sm font-medium">Metadata</h3>
              {Object.entries(node.metadata).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No metadata attached to this node.
                </p>
              ) : (
                <div className="space-y-3">
                  {Object.entries(node.metadata).map(([key, value]) => {
                    const renderedValue =
                      typeof value === "string" ? value : JSON.stringify(value);
                    const isUrl = typeof value === "string" && value.startsWith("http");

                    return (
                      <div className="rounded-lg border p-3" key={key}>
                        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                          {key}
                        </p>
                        {isUrl ? (
                          <a
                            className="mt-2 inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                            href={renderedValue}
                            rel="noreferrer"
                            target="_blank"
                          >
                            {renderedValue}
                            <ExternalLink className="size-3.5" />
                          </a>
                        ) : (
                          <p className="mt-2 break-words text-sm">{renderedValue}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <Separator />

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-medium">Relationships</h3>
                <Badge variant="secondary">{relationships.length}</Badge>
              </div>
              {relationships.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No connected edges for this node.
                </p>
              ) : (
                <div className="space-y-3">
                  {relationships.map(({ edge, relatedNode }) => (
                    <div className="rounded-lg border p-3" key={`${edge.source}-${edge.target}-${edge.relation}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{edge.relation}</Badge>
                        {relatedNode ? (
                          <button
                            className={cn(
                              buttonVariants({ variant: "link", size: "sm" }),
                              "h-auto px-0 py-0"
                            )}
                            onClick={() => onOpenNode(relatedNode.id)}
                            type="button"
                          >
                            <Link2 className="size-3.5" />
                            {relatedNode.label}
                          </button>
                        ) : (
                          <span className="text-sm">
                            {edge.source === node.id ? edge.target : edge.source}
                          </span>
                        )}
                      </div>
                      {edge.summary ? (
                        <p className="mt-2 text-sm text-muted-foreground">{edge.summary}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <Separator />

            <section className="space-y-2">
              <h3 className="text-sm font-medium">Content excerpt</h3>
              {node.content ? (
                <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                  {node.content}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No long-form content stored for this node.
                </p>
              )}
            </section>
          </div>
        ) : (
          <div className="px-6 py-5 text-sm text-muted-foreground">
            Select a node on the graph to inspect it.
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
