import { startSkyCast } from "../examples/skycast/server.ts";
import { ScriptedLLM } from "../examples/skycast/scriptedLLM.ts";
import { loadDocs } from "./docs.ts";
import { emitServer } from "./emit.ts";
import { printEvent, runPipeline, summary } from "./pipeline.ts";

console.log("Demo: made-up weather API, scripted model replies, real code execution\n");
const api = await startSkyCast();
try {
  const docs = await loadDocs("examples/skycast/docs.md");
  const reports = await runPipeline({ llm: new ScriptedLLM(), docs, baseUrl: api.url, sandbox: "process", onEvent: printEvent });
  console.log(summary(reports));
  console.log(`MCP server: ${await emitServer("output/skycast-demo", "skycast-demo", api.url, reports)}`);
} finally {
  api.close();
}
