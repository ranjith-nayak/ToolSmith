import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadEnv } from "../src/setup.ts";

test(".env wins over old values and is read again after a change", () => {
  const home = process.cwd();
  process.chdir(mkdtempSync(join(tmpdir(), "toolsmith-env-")));
  try {
    process.env.TS_TEST = "old";
    writeFileSync(".env", "TS_TEST=one\r\n");
    loadEnv();
    assert.equal(process.env.TS_TEST, "one");
    writeFileSync(".env", "TS_TEST=two\n");
    loadEnv();
    assert.equal(process.env.TS_TEST, "two");
  } finally {
    process.chdir(home);
  }
});
