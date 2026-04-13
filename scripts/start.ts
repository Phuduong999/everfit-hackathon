const rootDir = new URL("../", import.meta.url).pathname;
const apiHost = process.env.API_HOST ?? "127.0.0.1";
const apiPort = process.env.API_PORT ?? "8051";
const webHost = process.env.WEB_HOST ?? "127.0.0.1";
const webPort = process.env.WEB_PORT ?? "3100";

const processes = [
  {
    name: "api",
    proc: Bun.spawn({
      cmd: [
        "python3",
        "-m",
        "codex_swarm.api",
        "--host",
        apiHost,
        "--port",
        apiPort
      ],
      cwd: rootDir,
      stdout: "inherit",
      stderr: "inherit"
    })
  },
  {
    name: "web",
    proc: Bun.spawn({
      cmd: [
        "bun",
        "--bun",
        "next",
        "start",
        "--hostname",
        webHost,
        "--port",
        webPort
      ],
      cwd: rootDir,
      stdout: "inherit",
      stderr: "inherit",
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1"
      }
    })
  }
];

const shutdown = (code = 0) => {
  for (const { proc } of processes) {
    try {
      proc.kill();
    } catch {
      // Ignore teardown failures during shutdown.
    }
  }
  process.exit(code);
};

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

await Promise.race(
  processes.map(async ({ name, proc }) => {
    const exitCode = await proc.exited;
    if (exitCode !== 0) {
      console.error(`${name} exited with code ${exitCode}`);
      shutdown(exitCode);
    }
  })
);
