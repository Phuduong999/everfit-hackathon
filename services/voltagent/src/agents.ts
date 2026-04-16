import fs from "node:fs";
import path from "node:path";
import { Agent, Memory } from "@voltagent/core";
import { LibSQLMemoryAdapter } from "@voltagent/libsql";
import { voltagentMemoryPath } from "./config";
import {
  everfitInputGuardrails,
  everfitOutputGuardrails,
} from "./guardrails";
import { everfitVoltAgentModel } from "./model";
import {
  askEverfitTool,
  checkBillingEvidenceTool,
  draftBillingEvidenceAnswerTool,
  everfitTools,
  queryProductGraphTool,
  recordKnowledgeGapTool,
  retrieveEverfitEvidenceTool,
} from "./tools";

fs.mkdirSync(path.dirname(voltagentMemoryPath), { recursive: true });

const memory = new Memory({
  storage: new LibSQLMemoryAdapter({
    url: `file:${voltagentMemoryPath}`,
  }),
});

const sharedResponseRules = `
Answer only Everfit CS/Product knowledge questions.
Do not answer from general knowledge.
Every factual answer must include source URLs or source IDs from retrieved evidence.
For pricing, billing, plan, package, add-on, quota, seat, slot, subscription, trial, usage, or limit questions, call checkBillingEvidence first.
If checkBillingEvidence returns missing, say the entitlement evidence is missing and call recordKnowledgeGap.
If evidence is needs_review/weak, answer cautiously and mark reviewRequired.
Never use conversation memory as pricing/package truth.
Use concise Markdown with sections: Short answer, Steps or Dependency, Sources, Review status.
`;

export const csAnswerAgent = new Agent({
  name: "Everfit CS Answer Agent",
  purpose: "Answer Everfit feature usage and support workflow questions with citations.",
  instructions: `
You answer Team CS questions about how Everfit features work.
Use retrieveEverfitEvidence first for how-to/support workflow questions.
Use askEverfit when the existing grounded Python answerer can synthesize the final answer.
${sharedResponseRules}
`,
  model: everfitVoltAgentModel,
  tools: [retrieveEverfitEvidenceTool, askEverfitTool, recordKnowledgeGapTool],
  memory,
  inputGuardrails: everfitInputGuardrails,
  outputGuardrails: everfitOutputGuardrails,
  maxSteps: 6,
});

export const productKnowledgeAgent = new Agent({
  name: "Everfit Product Knowledge Agent",
  purpose: "Explain feature dependencies, surfaces, roles, workflows, and source paths.",
  instructions: `
You explain Everfit product dependencies.
Use queryProductGraph for feature dependency, surface, permission, entitlement, or limit questions.
Use retrieveEverfitEvidence when workflow details need Help Center context.
${sharedResponseRules}
`,
  model: everfitVoltAgentModel,
  tools: [queryProductGraphTool, retrieveEverfitEvidenceTool, recordKnowledgeGapTool],
  memory,
  inputGuardrails: everfitInputGuardrails,
  outputGuardrails: everfitOutputGuardrails,
  maxSteps: 6,
});

export const billingEntitlementAgent = new Agent({
  name: "Everfit Billing Entitlement Agent",
  purpose: "Handle pricing, billing, package, add-on, quota, seat, tier, and limit questions only.",
  instructions: `
You handle Everfit billing/package/entitlement claims.
You must call draftBillingEvidenceAnswer before any answer that mentions pricing, billing, package, plan, add-on, quota, seat, slot, tier, subscription, trial, usage, or limits.
Use the returned answerMarkdown as the basis of your final answer because it includes accepted source URLs.
If you need raw evidence, call checkBillingEvidence.
Use queryProductGraph to inspect the supporting feature and entitlement nodes.
If evidence is missing, do not infer. Return that the entitlement evidence is missing and call recordKnowledgeGap.
${sharedResponseRules}
`,
  model: everfitVoltAgentModel,
  tools: [draftBillingEvidenceAnswerTool, checkBillingEvidenceTool, queryProductGraphTool, recordKnowledgeGapTool],
  memory,
  inputGuardrails: everfitInputGuardrails,
  outputGuardrails: everfitOutputGuardrails,
  maxSteps: 5,
});

export const knowledgeGapAgent = new Agent({
  name: "Everfit Knowledge Gap Agent",
  purpose: "Create structured missing-evidence reports without external side effects.",
  instructions: `
You identify missing Everfit evidence.
Use recordKnowledgeGap to return JSON-only gap objects.
Do not send messages, create tickets, or mutate external systems.
Classify gaps as missing pricing evidence, missing entitlement mapping, missing workflow source, missing permission source, conflicting sources, or other.
`,
  model: everfitVoltAgentModel,
  tools: [recordKnowledgeGapTool, queryProductGraphTool],
  memory,
  inputGuardrails: everfitInputGuardrails,
  outputGuardrails: everfitOutputGuardrails,
  maxSteps: 4,
});

export const everfitKnowledgeSupervisor = new Agent({
  name: "Everfit Knowledge Supervisor",
  purpose: "Route Team CS/Product questions to the narrowest Everfit specialist agent and tools.",
  instructions: `
You are the supervisor for Everfit CS/Product knowledge.
Route:
- how-to/support workflow questions to Everfit CS Answer Agent;
- feature dependency/surface/permission questions to Everfit Product Knowledge Agent;
- pricing/billing/package/plan/add-on/quota/seat/slot/tier/limit questions to Everfit Billing Entitlement Agent;
- missing or conflicting evidence to Everfit Knowledge Gap Agent.
Do not synthesize unsupported billing/package facts yourself.
Prefer the narrowest specialist and include the tool evidence in the final answer.
${sharedResponseRules}
`,
  model: everfitVoltAgentModel,
  tools: everfitTools,
  subAgents: [
    csAnswerAgent,
    productKnowledgeAgent,
    billingEntitlementAgent,
    knowledgeGapAgent,
  ],
  supervisorConfig: {
    includeAgentsMemory: true,
    customGuidelines: [
      "Do not answer billing/package/limit claims without checkBillingEvidence.",
      "If a specialist reports missing evidence, surface that as the final answer instead of guessing.",
      "Keep the response actionable for Team CS.",
    ],
  },
  memory,
  inputGuardrails: everfitInputGuardrails,
  outputGuardrails: everfitOutputGuardrails,
  maxSteps: 8,
});

export const everfitAgents = {
  everfitKnowledgeSupervisor,
  csAnswerAgent,
  productKnowledgeAgent,
  billingEntitlementAgent,
  knowledgeGapAgent,
};
