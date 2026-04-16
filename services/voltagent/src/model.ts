import { createOpenAI } from "@ai-sdk/openai";
import {
  voltagentModel,
  voltagentOpenAIApiKey,
  voltagentOpenAIBaseUrl,
} from "./config";

function stripProviderPrefix(model: string) {
  return model.startsWith("openai/") ? model.slice("openai/".length) : model;
}

export const everfitVoltAgentModel = voltagentOpenAIBaseUrl
  ? createOpenAI({
      baseURL: voltagentOpenAIBaseUrl,
      apiKey: voltagentOpenAIApiKey,
      name: "everfit-openai-compatible",
    }).chat(stripProviderPrefix(voltagentModel))
  : voltagentModel;
