import type { LLM } from "./llm.ts";
import { CodeSchema, type Action } from "./types.ts";

export const CODE_RULES = `Write a plain JavaScript ES module with exactly one export:
export async function run(args, api) { ... }
- args holds the tool's parameters.
- api.request({ method, path, query, body }) calls the API and returns parsed JSON. It throws on an error status.
- path is relative to the base URL. Put values that go in the path through encodeURIComponent.
- Login is handled for you. Never add keys or tokens.
- Return a JSON-serialisable value that comes from the API. Never return made-up or fixed data.
- No imports, no fetch, no file access, no environment variables.`;

export function describe(action: Action, docs: string, baseUrl: string): string {
  const prefix = new URL(baseUrl).pathname.replace(/\/+$/, "");
  const note = prefix ? `The base URL already includes ${prefix}. If the docs show paths starting with ${prefix}, leave that part out.\n` : "";
  return `Base URL: ${baseUrl}\n${note}<action>\n${JSON.stringify(action, null, 2)}\n</action>\n<docs>\n${docs}\n</docs>`;
}

/** Step 2: one action in, code for one tool out. */
export async function generateCode(llm: LLM, action: Action, docs: string, baseUrl: string): Promise<string> {
  return (await llm.json("generate", CodeSchema, CODE_RULES, describe(action, docs, baseUrl))).code;
}
