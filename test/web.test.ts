import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWeb } from "../src/web.ts";

let web: Awaited<ReturnType<typeof startWeb>>;
before(async () => { web = await startWeb(0); });
after(() => web.close());

const post = (body: unknown, headers = {}) => fetch(`${web.url}/api/build`, { method: "POST", headers, body: JSON.stringify(body) });

test("the demo build streams progress and finishes", async () => {
  const events = (await (await post({ mode: "demo" })).text()).trim().split("\n").map((l) => JSON.parse(l));
  const done = events.at(-1);
  assert.equal(done.type, "done");
  assert.equal(done.passed, 3);
  assert.equal(events.filter((e) => e.type === "attempt").length, 5);
});

test("other websites can't start a build", async () => {
  assert.equal((await post({ mode: "demo" }, { origin: "https://evil.example" })).status, 403);
});

test("bad input gets a clear message", async () => {
  const res = await post({ mode: "real", docs: "x", api: "nope", name: "a", sandbox: "process", authIn: "none", authName: "" });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /must start with http/);
});
