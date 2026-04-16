import path from "node:path";

export const workspaceRoot = process.cwd();

export const everfitApiBaseUrl =
  process.env.EVERFIT_API_BASE_URL ?? "http://127.0.0.1:8051";

export const productGraphPath =
  process.env.EVERFIT_PRODUCT_GRAPH_PATH ??
  path.join(workspaceRoot, "data/everfit_product_graph.json");

export const voltagentModel =
  process.env.VOLTAGENT_MODEL ?? "openai/gpt-4o-mini";

export const voltagentOpenAIBaseUrl =
  process.env.VOLTAGENT_OPENAI_BASE_URL ?? process.env.LOCAL_LLM_BASE_URL ?? "";

export const voltagentOpenAIApiKey =
  process.env.VOLTAGENT_OPENAI_API_KEY ?? process.env.OPENAI_API_KEY ?? "local";

export const voltagentMemoryPath =
  process.env.VOLTAGENT_MEMORY_PATH ??
  path.join(workspaceRoot, ".voltagent/memory.db");

export const requestTimeoutMs = Number.parseInt(
  process.env.EVERFIT_VOLTAGENT_TIMEOUT_MS ?? "45000",
  10,
);

export const maxGraphResults = Number.parseInt(
  process.env.EVERFIT_PRODUCT_GRAPH_MAX_RESULTS ?? "8",
  10,
);
