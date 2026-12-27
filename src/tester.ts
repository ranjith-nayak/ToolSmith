import type { Proxy } from "./proxy.ts";
import { runInSandbox, type SandboxMode } from "./sandbox.ts";
import type { Action, TestResult } from "./types.ts";

/** Does this JSON contain a field with this name, at any depth? */
export function hasField(value: unknown, name: string): boolean {
  if (Array.isArray(value)) return value.some((v) => hasField(v, name));
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([k, v]) => k === name || hasField(v, name));
}

function parse(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

/** Step 3: run one tool for real and decide whether the result is correct. */
export async function testTool(action: Action, code: string, proxy: Proxy, mode: SandboxMode): Promise<TestResult> {
  proxy.responses.length = 0;
  const run = await runInSandbox(code, action.exampleArgs, proxy.url, mode);
  if (!run.ok) return { passed: false, error: run.error };
  if (!proxy.responses.length) {
    return { passed: false, error: "The tool returned a result without a successful API call. It must use api.request." };
  }
  const text = JSON.stringify(run.value);
  if (["null", "{}", "[]", '""'].includes(text)) return { passed: false, error: "The tool returned an empty result." };

  // The model chose the expected fields, and it can be wrong. Only trust the ones
  // the API really sent. Otherwise a correct tool fails, and "repairing" it teaches
  // the model to rename things until the test passes.
  const real = proxy.responses.map(parse);
  const expected = action.expectInResult.filter((f) => hasField(real, f));
  const missing = expected.filter((f) => !hasField(run.value, f));
  if (missing.length) {
    return { passed: false, error: `The API returned ${missing.join(", ")}, but the tool left it out. Got: ${text.slice(0, 500)}` };
  }
  return { passed: true, output: run.value, loose: expected.length === 0 };
}
