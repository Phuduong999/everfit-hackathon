import { VoltAgent } from "@voltagent/core";
import { createPinoLogger } from "@voltagent/logger";
import { honoServer } from "@voltagent/server-hono";
import { everfitAgents } from "./agents";

const logLevel = ["fatal", "error", "warn", "info", "debug", "trace", "silent"].includes(
  process.env.LOG_LEVEL ?? "",
)
  ? (process.env.LOG_LEVEL as "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent")
  : "info";

const logger = createPinoLogger({
  name: "everfit-voltagent",
  level: logLevel,
});

new VoltAgent({
  agents: everfitAgents,
  server: honoServer({
    port: Number.parseInt(process.env.VOLTAGENT_PORT ?? "3141", 10),
    hostname: process.env.VOLTAGENT_HOST ?? "127.0.0.1",
  }),
  logger,
});
