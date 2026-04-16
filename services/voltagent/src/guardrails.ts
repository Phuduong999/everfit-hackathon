import { createInputGuardrail, createOutputGuardrail } from "@voltagent/core";

const unrelatedPattern =
  /\b(weather|sports|stock price|celebrity|politics|recipe for|travel itinerary)\b/i;

const billingClaimPattern =
  /\b(add-?on|billing|charge|cost|limit|package|payment|plan|pricing|quota|seat|slot|subscription|tier|trial|usage)\b/i;

const acceptedEvidencePattern =
  /(https:\/\/everfit\.io\/pricing\/|help\.everfit\.io\/en\/articles\/|help\.everfit\.io\/en\/collections\/|\[S\d+\])/i;

export const everfitScopeInputGuardrail = createInputGuardrail({
  id: "everfit-scope-input",
  name: "Everfit Scope Input Guardrail",
  description: "Blocks clearly unrelated non-Everfit requests before model/tool execution.",
  severity: "warning",
  handler: async ({ inputText }) => {
    if (unrelatedPattern.test(inputText) && !/everfit/i.test(inputText)) {
      return {
        pass: false,
        action: "block",
        message:
          "This agent is scoped to Everfit CS/Product knowledge. Ask an Everfit product, support, billing, or workflow question.",
      };
    }
    return {
      pass: true,
      action: "allow",
    };
  },
});

export const billingEvidenceOutputGuardrail = createOutputGuardrail<string>({
  id: "billing-evidence-output",
  name: "Billing Evidence Output Guardrail",
  description:
    "Blocks billing/package/limit claims that do not cite accepted Everfit evidence.",
  severity: "critical",
  handler: async ({ outputText }) => {
    const text = outputText ?? "";
    if (!billingClaimPattern.test(text)) {
      return {
        pass: true,
        action: "allow",
      };
    }
    if (acceptedEvidencePattern.test(text)) {
      return {
        pass: true,
        action: "allow",
      };
    }
    return {
      pass: false,
      action: "block",
      message:
        "Billing, package, plan, add-on, quota, or limit claims must cite accepted Everfit pricing/billing evidence.",
    };
  },
});

export const everfitInputGuardrails = [everfitScopeInputGuardrail];
export const everfitOutputGuardrails = [billingEvidenceOutputGuardrail];
