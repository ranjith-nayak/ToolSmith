import type { Auth } from "./apiClient.mjs";
import { chunkDocs, searchDocs } from "./docs.ts";
import { extractActions } from "./extract.ts";
import { generateCode } from "./generate.ts";
import type { LLM } from "./llm.ts";
import { startProxy } from "./proxy.ts";
import { repairTool } from "./repair.ts";
import type { SandboxMode } from "./sandbox.ts";
import { testTool } from "./tester.ts";
import type { Action, Attempt, ToolReport } from "./types.ts";

export type PipelineEvent =
  | { type: "reading" }
  | { type: "actions"; actions: Action[]; skippedDocs: boolean }
  | { type: "writing"; tool: string }
  | { type: "attempt"; tool: string; attempt: Attempt }
  | { type: "tool"; tool: string; passed: boolean; repairs: number; loose: boolean };

export interface PipelineOptions {
  llm: LLM;
  docs: string;
  baseUrl: string;
  sandbox: SandboxMode;
  auth?: Auth;
  allowWrites?: boolean;
  maxTools?: number;
  onEvent?: (event: PipelineEvent) => void;
}

/** Docs -> actions -> code -> test -> repair. */
export async function runPipeline(o: PipelineOptions): Promise<ToolReport[]> {
  const emit = o.onEvent ?? (() => {});
  const proxy = await startProxy({ baseUrl: o.baseUrl, auth: o.auth, allowWrites: o.allowWrites, docker: o.sandbox === "docker" });
  try {
    emit({ type: "reading" });
    const chunks = chunkDocs(o.docs);
    const { actions, skippedDocs } = await extractActions(o.llm, chunks, o.baseUrl, o.maxTools ?? 6);
    emit({ type: "actions", actions, skippedDocs });

    const reports: ToolReport[] = [];
    for (const action of actions) {
      const tool = action.name;
      const docs = searchDocs(chunks, `${action.endpoint} ${action.name} ${action.description} ${action.params.map((p) => p.name).join(" ")}`);
      const test = async (code: string) => {
        const result = await testTool(action, code, proxy, o.sandbox);
        emit({ type: "attempt", tool, attempt: { code, result } });
        return result;
      };
      emit({ type: "writing", tool });
      let code = await generateCode(o.llm, action, docs, o.baseUrl);
      let result = await test(code);
      let repairs = 0;
      if (!result.passed) {
        ({ code, result, repairs } = await repairTool({ llm: o.llm, action, docs, baseUrl: o.baseUrl, code, error: result.error, test }));
      }
      emit({ type: "tool", tool, passed: result.passed, repairs, loose: result.passed && result.loose });
      reports.push({ action, code, result, repairs });
    }
    return reports;
  } finally {
    proxy.close();
  }
}

/** Prints progress for the command line. */
export function printEvent(e: PipelineEvent): void {
  if (e.type === "reading") console.log("Reading the docs");
  if (e.type === "actions") {
    console.log(`Found ${e.actions.length} actions: ${e.actions.map((a) => a.name).join(", ")}\n`);
    if (e.skippedDocs) console.log("Some of the docs were not read. Raise --max-tools to cover more.\n");
  }
  if (e.type === "attempt" && !e.attempt.result.passed) console.log(`  ✗ ${e.tool}: ${e.attempt.result.error}`);
  if (e.type === "tool") {
    console.log(e.passed
      ? `  ✓ ${e.tool}${e.repairs ? ` (fixed after ${e.repairs} ${e.repairs === 1 ? "repair" : "repairs"})` : ""}${e.loose ? " (lighter check)" : ""}`
      : `  ✗ ${e.tool}: not fixed`);
  }
}

export const summary = (r: ToolReport[]) => `\n${r.filter((x) => x.result.passed).length} of ${r.length} tools passed`;
