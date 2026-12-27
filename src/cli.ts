import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadDocs } from "./docs.ts";
import { emitServer } from "./emit.ts";
import { ChatLLM } from "./llm.ts";
import { printEvent, runPipeline, summary } from "./pipeline.ts";
import type { SandboxMode } from "./sandbox.ts";
import { authFromEnv, dockerRunning, isValidName, loadEnv } from "./setup.ts";

const USAGE = `Usage: npm run build-tools -- --docs <url or file> --api <base url> [options]

  --name <name>            folder name for the server (default: my-api)
  --max-tools <number>     most tools to build (default: 6)
  --auth-header <name>     send API_KEY from .env in this header
  --auth-query <name>      send API_KEY from .env in this query parameter
  --allow-writes           let tests send requests that change data
  --sandbox <docker|process>  process is weaker (default: docker)`;

try {
  const { values: v } = parseArgs({
    options: {
      docs: { type: "string" }, api: { type: "string" }, name: { type: "string", default: "my-api" },
      "max-tools": { type: "string", default: "6" }, "auth-header": { type: "string" }, "auth-query": { type: "string" },
      "allow-writes": { type: "boolean", default: false }, sandbox: { type: "string", default: "docker" },
    },
  });
  if (!v.docs || !v.api) throw new Error(USAGE);
  if (!isValidName(v.name)) throw new Error("--name can use lowercase letters, numbers and hyphens.");
  if (!["docker", "process"].includes(v.sandbox)) throw new Error("--sandbox must be docker or process.");
  const maxTools = Number(v["max-tools"]);
  if (!Number.isInteger(maxTools) || maxTools < 1) throw new Error("--max-tools must be a whole number above 0.");
  if (v.sandbox === "docker" && !(await dockerRunning())) {
    throw new Error("Docker isn't running. Start it, or add --sandbox process (weaker isolation).");
  }
  loadEnv();
  const auth = v["auth-header"] ? authFromEnv("header", v["auth-header"]) : authFromEnv(v["auth-query"] ? "query" : undefined, v["auth-query"]);
  const llm = ChatLLM.fromEnv();
  llm.onWait = (s) => console.log(`  The AI provider is busy. Trying again in ${s} seconds`);
  const reports = await runPipeline({
    llm, docs: await loadDocs(v.docs), baseUrl: v.api, sandbox: v.sandbox as SandboxMode,
    auth, allowWrites: v["allow-writes"], maxTools, onEvent: printEvent,
  });
  console.log(summary(reports));
  console.log(`MCP server: ${await emitServer(join("output", v.name), v.name, v.api, reports, auth)}`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
