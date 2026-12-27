import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { ChatLLM } from "../src/llm.ts";
import { CodeSchema } from "../src/types.ts";

test("the model client waits when rate limited and asks again after a bad reply", async () => {
  const seen: { messages: unknown[]; model: string }[] = [];
  let n = 0;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    seen.push(JSON.parse(body));
    assert.equal(req.headers.authorization, "Bearer k");
    if (++n === 1) { res.writeHead(429, { "retry-after": "0.01" }); return res.end(); }
    const content = n === 2 ? "Sorry, here you go" : '```json\n{"code":"ok"}\n```';
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const llm = new ChatLLM(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, "k", "m");
    assert.deepEqual(await llm.json("generate", CodeSchema, "s", "u"), { code: "ok" });
    assert.equal(n, 3);
    assert.equal(seen[2].messages.length, 4);
  } finally {
    server.close();
  }
});

test("a request that hangs is tried again", async () => {
  let n = 0;
  const server = createServer((_req, res) => {
    if (++n === 1) return; // Never answers.
    res.end(JSON.stringify({ choices: [{ message: { content: '{"code":"ok"}' } }] }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const llm = new ChatLLM(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, "k", "m", 200);
    assert.deepEqual(await llm.json("generate", CodeSchema, "s", "u"), { code: "ok" });
    assert.equal(n, 2);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
