import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { loadDocs } from "../src/docs.ts";
import { ChatLLM } from "../src/llm.ts";
import { printEvent, runPipeline } from "../src/pipeline.ts";
import { dockerRunning, loadEnv } from "../src/setup.ts";
import { toMarkdown, type EvalRow } from "./report.ts";

// Measures ToolSmith on real APIs. Uses your model key, so it costs money on paid models.
try {
  const { values } = parseArgs({ options: { only: { type: "string" }, set: { type: "string", default: "apis" }, sandbox: { type: "string", default: "docker" }, "max-tools": { type: "string", default: "4" } } });
  loadEnv();
  const llm = ChatLLM.fromEnv();
  llm.onWait = (s) => console.log(`  The AI provider is busy. Trying again in ${s} seconds`);
  const sandbox = values.sandbox === "process" ? "process" : "docker";
  if (sandbox === "docker" && !(await dockerRunning())) throw new Error("Docker isn't running. Start it, or add --sandbox process (weaker isolation).");
  if (!["apis", "new-apis"].includes(values.set)) throw new Error("--set must be apis or new-apis.");
  const all = JSON.parse(await readFile(`evals/${values.set}.json`, "utf8")) as { name: string; docs: string; api: string }[];
  const apis = values.only ? all.filter((a) => a.name === values.only) : all;
  if (!apis.length) throw new Error(`No API called ${values.only} in evals/${values.set}.json.`);

  const rows: EvalRow[] = [];
  const attempts: { api: string; tool: string; code: string; error: string | null }[] = [];
  for (const { name, docs, api } of apis) {
    console.log(`\n== ${name}`);
    try {
      const reports = await runPipeline({ llm, docs: await loadDocs(docs), baseUrl: api, sandbox, maxTools: Number(values["max-tools"]), onEvent: (e) => {
        printEvent(e);
        if (e.type === "attempt") attempts.push({ api: name, tool: e.tool, code: e.attempt.code, error: e.attempt.result.passed ? null : e.attempt.result.error });
      } });
      rows.push({
        name, tools: reports.length,
        loose: reports.filter((r) => r.result.passed && r.result.loose).length,
        first: reports.filter((r) => r.result.passed && r.repairs === 0).length,
        final: reports.filter((r) => r.result.passed).length,
      });
    } catch (e) {
      console.log(`  Failed: ${(e as Error).message}`);
      rows.push({ name, tools: 0, first: 0, final: 0, error: (e as Error).message });
    }
  }
  // A run on one API is a spot check, so it never replaces the full results.
  const file = values.only ? `evals/RESULTS-${values.only}.md` : values.set === "apis" ? "evals/RESULTS.md" : `evals/RESULTS-${values.set}.md`;
  await writeFile(file, toMarkdown(rows, process.env.LLM_MODEL!, new Date()));
  await writeFile(file.replace(".md", "-attempts.json"), JSON.stringify(attempts, null, 2));
  console.log(`\nSaved ${file}`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
