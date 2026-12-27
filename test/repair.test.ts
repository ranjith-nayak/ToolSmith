import assert from "node:assert/strict";
import { test } from "node:test";
import { startSkyCast } from "../examples/skycast/server.ts";
import { ScriptedLLM } from "../examples/skycast/scriptedLLM.ts";
import { loadDocs } from "../src/docs.ts";
import { extractActions } from "../src/extract.ts";
import { describe } from "../src/generate.ts";
import { runPipeline } from "../src/pipeline.ts";
import { MAX_REPAIRS, isWorthRepairing, repairTool } from "../src/repair.ts";
import type { Action } from "../src/types.ts";

test("get_forecast is fixed in two repairs", async () => {
  const api = await startSkyCast();
  try {
    const docs = await loadDocs("examples/skycast/docs.md");
    const reports = await runPipeline({ llm: new ScriptedLLM(), docs, baseUrl: api.url, sandbox: "process" });
    const forecast = reports.find((r) => r.action.name === "get_forecast")!;
    assert.equal(forecast.result.passed, true, "get_forecast still fails");
    assert.equal(forecast.repairs, 2);
  } finally {
    api.close();
  }
});

test("it gives up after MAX_REPAIRS and reports the last error", async () => {
  const action: Action = { name: "x", description: "", endpoint: "", params: [], exampleArgs: {}, expectInResult: ["y"] };
  let tests = 0;
  const out = await repairTool({
    llm: new ScriptedLLM(), action, docs: "", baseUrl: "http://x", code: "old", error: "first error",
    test: async () => ({ passed: false, error: `error ${++tests}` }),
  });
  assert.equal(tests, MAX_REPAIRS);
  assert.equal(out.repairs, MAX_REPAIRS);
  assert.deepEqual(out.result, { passed: false, error: `error ${MAX_REPAIRS}` });
});

test("it doesn't waste repairs on problems code can't fix", () => {
  assert.equal(isWorthRepairing("GET /x returned 401: bad key"), false);
  assert.equal(isWorthRepairing("GET /x returned 429: slow down"), false);
  assert.equal(isWorthRepairing("GET /x returned 503: down"), false);
  assert.equal(isWorthRepairing("GET /x returned 400: lat is required"), true);
});

test("a made-up field name can't fail a correct tool", async () => {
  const { actions } = await extractActions(new ScriptedLLM(), ["Docs that mention lat but not the other fields."], "http://x", 6);
  assert.deepEqual(actions.map((a) => a.expectInResult), [["lat"], [], []]);
});

test("the model is told not to repeat the base path", () => {
  const action: Action = { name: "x", description: "", endpoint: "", params: [], exampleArgs: {}, expectInResult: [] };
  assert.match(describe(action, "", "https://a.example/api/v2"), /already includes \/api\/v2\./);
  assert.doesNotMatch(describe(action, "", "https://a.example/"), /already includes/);
});
