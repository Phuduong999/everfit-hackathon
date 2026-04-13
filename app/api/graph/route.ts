import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import type { GraphEdge, GraphNode, GraphPayload } from "@/lib/types";


export const dynamic = "force-dynamic";

function countBy<T extends string>(values: T[]) {
  return values.reduce<Record<string, number>>((counts, value) => {
    counts[value] = (counts[value] ?? 0) + 1;
    return counts;
  }, {});
}

export async function GET() {
  try {
    const graphPath = path.join(process.cwd(), "data", "everfit_help_graph.json");
    const graph = JSON.parse(
      await readFile(graphPath, "utf-8")
    ) as Omit<GraphPayload, "derived">;

    const nodes = graph.nodes as GraphNode[];
    const edges = graph.edges as GraphEdge[];

    return NextResponse.json<GraphPayload>({
      ...graph,
      derived: {
        nodeCount: nodes.length,
        edgeCount: edges.length,
        kindCounts: countBy(nodes.map((node) => node.kind)),
        relationCounts: countBy(edges.map((edge) => edge.relation))
      }
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to read the local graph file"
      },
      {
        status: 500
      }
    );
  }
}
