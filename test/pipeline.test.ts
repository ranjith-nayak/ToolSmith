import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { toMarkdown } from "../evals/report.ts";
import { startSkyCast } from "../examples/skycast/server.ts";
import { ScriptedLLM } from "../examples/skycast/scriptedLLM.ts";
import { chunkDocs, htmlToText, loadDocs, searchDocs } from "../src/docs.ts";
import { emitServer } from "../src/emit.ts";
import { runPipeline } from "../src/pipeline.ts";
import { startProxy } from "../src/proxy.ts";
import { runInSandbox } from "../src/sandbox.ts";
import { testTool } from "../src/tester.ts";
import type { Action, ToolReport } from "../src/types.ts";

let api: Awaited<ReturnType<typeof startSkyCast>>;
before(async () => { api = await startSkyCast(); });
after(() => api.close());

const action: Action = { name: "get_thing", description: "Get it", endpoint: "GET /thing", params: [], exampleArgs: {}, expectInResult: ["tempC"] };

async function call(file: string, name: string, args: Record<string, unknown>, env: Record<string, string> = {}) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [file], env: { PATH: process.env.PATH ?? "", ...env } }));
  try {
    return { tools: (await client.listTools()).tools.map((t) => t.name), res: await client.callTool({ name, arguments: args }) };
  } finally {
    await client.close();
  }
}

test("html docs become plain text", () => {
  assert.equal(htmlToText("<script>x()</script><h1>Hi</h1><p>a &lt; b</p>"), "Hi\n a < b");
});

test("search finds the right part of long docs", () => {
  const filler = Array.from({ length: 60 }, (_, i) => `## Topic ${i}\n${"general words about billing ".repeat(40)}`);
  filler.splice(40, 0, "## Tides\nCall /tides with a harbour code.");
  const chunks = chunkDocs(filler.join("\n\n"));
  const found = searchDocs(chunks, "GET /tides harbour");
  assert.ok(found.includes("harbour code"));
  assert.ok(found.length < 13_000);
});

test("chunking loses no text", () => {
  const text = `# A\n${"x".repeat(9000)}\n\n# B\nend`;
  assert.equal(chunkDocs(text).join("").replace(/\s/g, ""), text.replace(/\s/g, ""));
});

test("sandbox blocks file writes and hides secrets", async () => {
  process.env.SECRET_FOR_TEST = "hunter2";
  const write = await runInSandbox(`import fs from "node:fs"; export async function run() { fs.writeFileSync("x.txt", "x"); }`, {}, api.url, "process");
  assert.equal(write.ok, false);
  const env = await runInSandbox(`export async function run() { return process.env.SECRET_FOR_TEST ?? "hidden"; }`, {}, api.url, "process");
  assert.deepEqual(env, { ok: true, value: "hidden" });
});

test("tools can't call another site through the api client", async () => {
  const r = await runInSandbox(`export async function run(a, api) { return api.request({ path: "https://example.com/" }); }`, {}, api.url, "process");
  assert.ok(!r.ok && r.error.includes("only call their own API"));
});

test("a tool that fakes its answer fails", async () => {
  const proxy = await startProxy({ baseUrl: api.url });
  const r = await testTool(action, `export async function run() { return { tempC: 20 }; }`, proxy, "process");
  proxy.close();
  assert.ok(!r.passed && r.error.includes("without a successful API call"));
});

test("a wrong guess about field names can't fail a correct tool", async () => {
  const proxy = await startProxy({ baseUrl: api.url });
  const code = `export async function run(a, api) { return api.request({ path: "/current", query: { city: "Mumbai" } }); }`;
  const wrongGuess = await testTool({ ...action, expectInResult: ["temperatures"] }, code, proxy, "process");
  const rightGuess = await testTool(action, code, proxy, "process");
  const droppedField = await testTool(action, code.replace("return api.request", "const r = await api.request").replace("}); }", "}); return { sky: r.sky }; }"), proxy, "process");
  proxy.close();
  assert.ok(wrongGuess.passed && wrongGuess.loose);
  assert.ok(rightGuess.passed && !rightGuess.loose);
  assert.ok(!droppedField.passed && droppedField.error.includes("left it out"));
});

test("write requests are blocked while testing", async () => {
  const proxy = await startProxy({ baseUrl: api.url });
  const r = await testTool(action, `export async function run(a, api) { return api.request({ method: "DELETE", path: "/x" }); }`, proxy, "process");
  proxy.close();
  assert.ok(!r.passed && r.error.includes("blocked a DELETE"));
});

test("the API key reaches the API but not the generated code or another site", async () => {
  let leaked: string | undefined;
  const other = createServer((q, s) => { leaked = q.headers["x-key"] as string; s.end("{}"); });
  await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
  const secure = createServer((q, s) => {
    if (q.url === "/away") { s.writeHead(302, { location: `http://127.0.0.1:${(other.address() as AddressInfo).port}/` }); return s.end(); }
    if (q.headers["x-key"] !== "s3cret") { s.writeHead(401); return s.end("{}"); }
    s.end(JSON.stringify({ tempC: 1, echo: q.headers["x-key"] }));
  });
  await new Promise<void>((r) => secure.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(secure.address() as AddressInfo).port}`;
  const auth = { in: "header" as const, name: "x-key", value: "s3cret" };
  const proxy = await startProxy({ baseUrl, auth });
  try {
    const code = `export async function run(a, api) { return api.request({ path: "/thing" }); }`;
    const result = await testTool(action, code, proxy, "process");
    assert.ok(result.passed);
    assert.ok(!JSON.stringify(result).includes("s3cret"));
    await testTool(action, code.replace("/thing", "/away"), proxy, "process");
    assert.equal(leaked, undefined);

    const report: ToolReport = { action, code, result, repairs: 0 };
    const file = await emitServer("output/test-auth", "secure", baseUrl, [report], auth);
    const { res } = await call(file, "get_thing", {}, { API_KEY: "s3cret" });
    assert.match(JSON.stringify(res.content), /tempC/);
  } finally {
    proxy.close(); secure.close(); other.close();
  }
});

test("the API key stays hidden when the API repeats it in another form", async () => {
  // APIs often echo the token without "Bearer", or put the key in a "next page" link.
  const echo = createServer((q, s) => s.end(JSON.stringify({ token: q.headers.authorization?.split(" ")[1], next: `${q.url}&page=2` })));
  await new Promise<void>((r) => echo.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(echo.address() as AddressInfo).port}`;
  try {
    for (const auth of [
      { in: "header" as const, name: "authorization", value: "Bearer s3cret-token" },
      { in: "query" as const, name: "key", value: "s3cret+a/b==" },
    ]) {
      const proxy = await startProxy({ baseUrl, auth });
      const text = await (await fetch(`${proxy.url}list?a=1`)).text();
      proxy.close();
      assert.ok(!text.includes("s3cret"), text);
      assert.ok(text.includes("[hidden]") && text.includes("page=2"));
    }
  } finally {
    echo.close();
  }
});

test("docs go in and a working MCP server comes out, repaired tool included", async () => {
  const docs = await loadDocs("examples/skycast/docs.md");
  const reports = await runPipeline({ llm: new ScriptedLLM(), docs, baseUrl: api.url, sandbox: "process" });
  const { tools, res } = await call(await emitServer("output/test", "skycast", api.url, reports), "get_forecast", { city: "Mumbai" });
  assert.deepEqual(tools, ["search_city", "get_current", "get_forecast"]);
  assert.match(JSON.stringify(res.content), /rainChance/);
});

test("the results table adds up", () => {
  const md = toMarkdown([{ name: "a", tools: 4, first: 2, final: 3 }, { name: "b", tools: 0, first: 0, final: 0, error: "no docs" }], "m", new Date(0));
  assert.match(md, /\*\*50%\*\* \(2 of 4/);
  assert.match(md, /\*\*75%\*\* \(3 of 4/);
});
