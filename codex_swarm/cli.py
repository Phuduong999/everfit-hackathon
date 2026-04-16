from __future__ import annotations

import argparse
from pathlib import Path
import sys

from .agent import CodexAgent
from .graph import SwarmVault
from .llm import LocalLLMClient, LocalLLMConfig


def default_graph_path() -> str:
    return str(Path("data/everfit_help_graph.json"))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run a Codex -> SwarmVault -> local LLM request."
    )
    parser.add_argument("query", nargs="+", help="User request to send through the agent")
    parser.add_argument(
        "--graph",
        default=default_graph_path(),
        help="Path to the SwarmVault JSON file",
    )
    parser.add_argument(
        "--product-graph",
        default="data/everfit_product_graph.json",
        help="Path to the Everfit product dependency graph JSON file",
    )
    parser.add_argument("--top-k", type=int, default=4, help="Number of seed nodes to retrieve")
    parser.add_argument("--hops", type=int, default=1, help="Graph expansion depth")
    parser.add_argument(
        "--show-context",
        action="store_true",
        help="Print the retrieval context before the model answer",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the generated prompt without calling the local LLM",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    user_request = " ".join(args.query).strip()
    graph_path = Path(args.graph)
    if not graph_path.exists():
        parser.error(
            f"Graph file not found: {graph_path}. "
            "Run `python3 -m codex_swarm.help_center --output data/everfit_help_graph.json` first."
        )

    vault = SwarmVault.from_file(graph_path)
    product_graph_path = Path(args.product_graph)
    product_vault = SwarmVault.from_file(product_graph_path) if product_graph_path.exists() else None
    config = LocalLLMConfig.from_env()
    agent = CodexAgent(vault=vault, llm=LocalLLMClient(config), product_vault=product_vault)

    retrieval, prompt = agent.build_prompt(
        user_request=user_request,
        top_k=args.top_k,
        hops=args.hops,
    )

    if args.show_context:
        print("=== SwarmVault Context ===")
        print(retrieval.context)
        print()

    if args.dry_run:
        print("=== Generated Prompt ===")
        print(prompt)
        if retrieval.sources:
            print()
            print("=== Sources ===")
            for source in retrieval.sources:
                print(f"[{source.source_id}] {source.title} ({source.kind})")
                print(f"    {source.url}")
        return 0

    try:
        reply = agent.answer(user_request=user_request, top_k=args.top_k, hops=args.hops)
    except RuntimeError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    print(reply.answer)
    if reply.sources:
        print()
        print("Sources:")
        for source in reply.sources:
            print(f"- [{source.source_id}] {source.title} ({source.kind}): {source.url}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
