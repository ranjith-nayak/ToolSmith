import { CODE_RULES, describe } from "./generate.ts";
import type { LLM } from "./llm.ts";
import { CodeSchema, type Action, type TestResult } from "./types.ts";

export const MAX_REPAIRS = 3;

const SYSTEM = `You fix a tool that failed its test. Work out why it failed from the error and the docs, then return the whole corrected module.
${CODE_RULES}`;

export interface RepairInput {
  llm: LLM;
  action: Action;
  docs: string;
  baseUrl: string;
  /** The code that failed. */
  code: string;
  /** Why it failed. */
  error: string;
  /** Runs new code in the sandbox and tells you if it passed. */
  test: (code: string) => Promise<TestResult>;
}

export interface RepairOutput {
  code: string;
  result: TestResult;
  repairs: number;
}

/** New code can't fix a bad key, a rate limit, a blocked write or an API that is down. */
export function isWorthRepairing(error: string): boolean {
  return !/returned (401|403|429|5\d\d):/.test(error);
}

/**
 * Step 4: show the model its own code and the error, and test what comes back.
 * Each round uses the newest code and newest error, so the model builds on its
 * last try instead of solving the same problem again.
 */
export async function repairTool({ llm, action, docs, baseUrl, code, error, test }: RepairInput): Promise<RepairOutput> {
  let result: TestResult = { passed: false, error };
  let repairs = 0;
  while (!result.passed && repairs < MAX_REPAIRS && isWorthRepairing(result.error)) {
    const user = `${describe(action, docs, baseUrl)}\n<code>\n${code}\n</code>\n<error>\n${result.error}\n</error>`;
    ({ code } = await llm.json("repair", CodeSchema, SYSTEM, user));
    result = await test(code);
    repairs++;
  }
  return { code, result, repairs };
}
