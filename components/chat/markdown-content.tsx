import type { ReactElement, ReactNode } from "react";
import { Children, Fragment, cloneElement, isValidElement, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import type { SourceReference } from "@/lib/types";
import { cn } from "@/lib/utils";

type MarkdownContentProps = {
  className?: string;
  content: string;
  highlightedSourceId?: string | null;
  onCitationClick?: (sourceId: string) => void;
  sources?: SourceReference[];
};

export function MarkdownContent({
  className,
  content,
  highlightedSourceId,
  onCitationClick,
  sources = []
}: MarkdownContentProps) {
  const sourceMap = useMemo(
    () => new Map(sources.map((source) => [source.source_id, source] as const)),
    [sources]
  );
  const bodyContent = useMemo(() => stripSourcesSection(content), [content]);

  return (
    <div className={cn("space-y-6", className)}>
      <ReactMarkdown
        components={{
          h1: ({ children }) => (
            <h1 className="font-serif text-[38px] font-semibold tracking-[-0.024em] text-[#2a2620] sm:text-[42px] lg:text-[46px]">
              {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-serif text-[29px] font-semibold tracking-[-0.02em] text-[#2b2721] sm:text-[31px] lg:text-[33px]">
              {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-serif text-[24px] font-semibold tracking-[-0.018em] text-[#2f2a24] sm:text-[26px]">
              {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
            </h3>
          ),
          p: ({ children }) => (
            <p className="font-serif text-[22px] leading-[1.74] tracking-[-0.014em] text-[#322d27] sm:text-[24px] lg:text-[25px]">
              {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc space-y-2.5 pl-8 font-serif text-[22px] leading-[1.74] tracking-[-0.014em] text-[#322d27] sm:text-[24px] lg:text-[25px]">
              {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal space-y-2.5 pl-8 font-serif text-[22px] leading-[1.74] tracking-[-0.014em] text-[#322d27] sm:text-[24px] lg:text-[25px]">
              {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
            </ol>
          ),
          li: ({ children }) => <li>{transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-[#d8d1c4] pl-5 font-serif text-[22px] italic leading-[1.74] tracking-[-0.014em] text-[#5e5850] sm:text-[24px] lg:text-[25px]">
              {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
            </blockquote>
          ),
          code: ({ children, className, ...props }) => {
            const isBlock = Boolean(className);
            if (isBlock) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            }

            return (
              <code className="rounded-md bg-[#f3eee4] px-1.5 py-0.5 text-[0.82em] text-[#423d36]" {...props}>
                {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
              </code>
            );
          },
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-2xl border border-[#ece5d8] bg-[#faf7f1] p-4 text-sm leading-6">
              {children}
            </pre>
          ),
          strong: ({ children }) => <strong className="font-semibold text-[#27231e]">{transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}</strong>,
          a: ({ children, href }) => (
            <a
              className="text-[#4f6f93] underline decoration-[#c7d6e5] underline-offset-4 hover:text-[#355573]"
              href={href}
              rel="noreferrer"
              target="_blank"
            >
              {transformChildren(children, sourceMap, highlightedSourceId, onCitationClick)}
            </a>
          )
        }}
      >
        {bodyContent}
      </ReactMarkdown>
    </div>
  );
}

function transformChildren(
  children: ReactNode,
  sourceMap: Map<string, SourceReference>,
  highlightedSourceId?: string | null,
  onCitationClick?: (sourceId: string) => void
): ReactNode {
  return Children.map(children, (child, index) => {
    if (typeof child === "string") {
      return (
        <Fragment key={index}>
          {renderCitationString(child, sourceMap, highlightedSourceId, onCitationClick)}
        </Fragment>
      );
    }

    if (isValidElement<{ children?: ReactNode }>(child) && child.props.children !== undefined) {
      return cloneElement(child as ReactElement<{ children?: ReactNode }>, {
        key: index,
        children: transformChildren(child.props.children, sourceMap, highlightedSourceId, onCitationClick)
      });
    }

    return child;
  });
}

function renderCitationString(
  text: string,
  sourceMap: Map<string, SourceReference>,
  highlightedSourceId?: string | null,
  onCitationClick?: (sourceId: string) => void
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const parts = text.split(/(\[S\d+\])/g);

  parts.forEach((part, index) => {
    if (!part) {
      return;
    }

    if (/^\[S\d+\]$/.test(part)) {
      const sourceId = part.slice(1, -1);
      const source = sourceMap.get(sourceId);
      const label = source ? compactSourceLabel(source) : sourceId;
      const pill = (
        <button
          className={cn(
            "mx-0.5 inline-flex items-center rounded-lg bg-[#efebe4] px-2 py-0.5 text-[12px] font-medium leading-5 text-[#666057] transition hover:bg-[#e4ddd1]",
            highlightedSourceId === sourceId && "ring-2 ring-[#d9ccb6]"
          )}
          data-source-id={sourceId}
          onClick={() => onCitationClick?.(sourceId)}
          type="button"
        >
          {label}
        </button>
      );

      if (!source) {
        nodes.push(<Fragment key={`citation-${index}`}>{pill}</Fragment>);
        return;
      }

      nodes.push(
        <HoverCard key={`citation-${index}`}>
          <HoverCardTrigger>{pill}</HoverCardTrigger>
          <HoverCardContent className="w-72 rounded-2xl border border-[#ece5d8] bg-white p-3 text-[#322d27] shadow-lg ring-1 ring-[#ece5d8]">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#8a8378]">
                  {source.source_id}
                </span>
                <span className="rounded-full bg-[#f3eee4] px-2 py-0.5 text-[11px] text-[#665f56]">
                  {source.kind}
                </span>
              </div>
              <p className="text-sm font-medium leading-5">{source.title}</p>
              <p className="line-clamp-2 text-xs text-[#7f786f]">{source.url}</p>
            </div>
          </HoverCardContent>
        </HoverCard>
      );
      return;
    }

    nodes.push(<Fragment key={`text-${index}`}>{part}</Fragment>);
  });

  return nodes;
}

function stripSourcesSection(content: string) {
  return content.split(/\n##\s+Sources\b/i)[0]?.trim() ?? content;
}

function compactSourceLabel(source: SourceReference) {
  const host = extractHost(source.url);
  if (host) {
    return host;
  }

  const compactTitle = source.title.trim().replace(/\s+/g, " ");
  if (compactTitle.length <= 16) {
    return compactTitle.toLowerCase();
  }

  return `${compactTitle.slice(0, 14).trim().toLowerCase()}+1`;
}

function extractHost(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "").replace(/\.[^.]+$/, "");
  } catch {
    return "";
  }
}
