import { createTool } from "@voltagent/core";
import { z } from "zod";
import { postEverfitJson } from "./http";
import type { AskResponse, RetrieveResponse } from "./types";

const evidenceRequestSchema = z.object({
  query: z.string().min(1).describe("The Everfit product/support question."),
  sessionId: z
    .string()
    .optional()
    .describe("Stable CS thread/session id for follow-up context."),
  topK: z.number().int().min(1).max(12).default(4),
  hops: z.number().int().min(0).max(3).default(1),
  includeContext: z.boolean().default(false),
});

export const retrieveEverfitEvidenceTool = createTool({
  name: "retrieveEverfitEvidence",
  description:
    "Read-only retrieval over Everfit Help Center and product evidence. Use this for how-to/product workflow questions before answering.",
  tags: ["everfit", "retrieval", "read-only"],
  parameters: evidenceRequestSchema,
  execute: async ({ query, sessionId, topK, hops, includeContext }) => {
    const response = await postEverfitJson<object, RetrieveResponse>("/v1/retrieve", {
      query,
      session_id: sessionId,
      top_k: topK,
      hops,
      include_context: includeContext,
      include_prompt: false,
    });
    return response;
  },
});

export const askEverfitTool = createTool({
  name: "askEverfit",
  description:
    "Read-only call to the existing Everfit grounded answer API. Use after retrieval when a direct grounded answer is appropriate.",
  tags: ["everfit", "answer", "read-only"],
  parameters: evidenceRequestSchema.extend({
    includePrompt: z.boolean().default(false),
  }),
  execute: async ({ query, sessionId, topK, hops, includeContext, includePrompt }) => {
    const response = await postEverfitJson<object, AskResponse>("/v1/ask", {
      query,
      session_id: sessionId,
      top_k: topK,
      hops,
      include_context: includeContext,
      include_prompt: includePrompt,
    });
    return response;
  },
});

export const queryProductGraphTool = createTool({
  name: "queryProductGraph",
  description:
    "Read-only query over the Everfit product dependency graph. Use for feature dependencies, surfaces, permissions, plans, add-ons, usage, quotas, or limits.",
  tags: ["everfit", "product-graph", "read-only"],
  parameters: z.object({
    query: z.string().min(1),
    limit: z.number().int().min(1).max(20).default(8),
  }),
  execute: async ({ query, limit }) =>
    postEverfitJson<object, unknown>("/v1/product-graph/query", {
      query,
      limit,
    }),
});

export const checkBillingEvidenceTool = createTool({
  name: "checkBillingEvidence",
  description:
    "Mandatory read-only guard tool before answering any pricing, billing, plan, package, add-on, tier, quota, seat, slot, usage, or limit question.",
  tags: ["everfit", "billing", "guardrail", "read-only"],
  parameters: z.object({
    question: z.string().min(1),
    featureId: z
      .string()
      .optional()
      .describe("Optional product graph feature id, for example feature:autoflow."),
  }),
  execute: async ({ question, featureId }) =>
    postEverfitJson<object, unknown>("/v1/billing-evidence/check", {
      question,
      feature_id: featureId,
      limit: 16,
    }),
});

export const draftBillingEvidenceAnswerTool = createTool({
  name: "draftBillingEvidenceAnswer",
  description:
    "Draft a citation-safe billing/package/limit answer from accepted Everfit billing evidence. Use this after or instead of checkBillingEvidence for billing answers.",
  tags: ["everfit", "billing", "answer", "read-only"],
  parameters: z.object({
    question: z.string().min(1),
    featureId: z
      .string()
      .optional()
      .describe("Optional product graph feature id, for example feature:autoflow."),
  }),
  execute: async ({ question, featureId }) => {
    const evidence = await postEverfitJson<object, {
      ok: boolean;
      status: string;
      reason: string;
      review_required: boolean;
      claims: Array<{ summary: string; metadata?: Record<string, unknown> }>;
      billing_sources: Array<{ label: string; metadata?: Record<string, unknown> }>;
    }>("/v1/billing-evidence/check", {
      question,
      feature_id: featureId,
      limit: 16,
    });
    const claims = evidence.claims.slice(0, 4);
    const sourceUrls = Array.from(
      new Set(
        evidence.billing_sources
          .map((source) => String(source.metadata?.url ?? ""))
          .filter(Boolean),
      ),
    );
    const answerMarkdown = [
      "## Short answer",
      evidence.status === "missing"
        ? "I do not have enough Everfit entitlement evidence to answer this billing/package question safely."
        : claims.map((claim) => `- ${claim.summary}`).join("\n"),
      "",
      "## Review status",
      `- Evidence status: ${evidence.status}`,
      `- Review required: ${evidence.review_required ? "yes" : "no"}`,
      `- Reason: ${evidence.reason}`,
      "",
      "## Sources",
      ...(sourceUrls.length ? sourceUrls.map((url) => `- ${url}`) : ["- No accepted billing source found."]),
    ].join("\n");

    return {
      ...evidence,
      answerMarkdown,
    };
  },
});

export const recordKnowledgeGapTool = createTool({
  name: "recordKnowledgeGap",
  description:
    "Create a local structured knowledge-gap object when evidence is missing. Phase 1 is JSON-only and has no external side effects.",
  tags: ["everfit", "knowledge-gap", "read-only"],
  parameters: z.object({
    question: z.string().min(1),
    gapType: z.enum([
      "missing_pricing_evidence",
      "missing_entitlement_mapping",
      "missing_workflow_source",
      "missing_permission_source",
      "conflicting_sources",
      "other",
    ]),
    missingSourceType: z.string().optional(),
    candidateSources: z.array(z.string()).default([]),
  }),
  execute: async ({ question, gapType, missingSourceType, candidateSources }) => ({
    ok: true,
    sideEffect: "none",
    reviewRequired: true,
    gap: {
      question,
      gapType,
      missingSourceType: missingSourceType ?? null,
      candidateSources,
      createdAt: new Date().toISOString(),
    },
  }),
});

export const everfitTools = [
  retrieveEverfitEvidenceTool,
  askEverfitTool,
  queryProductGraphTool,
  checkBillingEvidenceTool,
  draftBillingEvidenceAnswerTool,
  recordKnowledgeGapTool,
];
