import { execFile } from "node:child_process";
import { copyFile, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type SandboxMode = "docker" | "process";
export type RunOutcome = { ok: true; value: unknown } | { ok: false; error: string };

const TIMEOUT_MS = 20_000;
const MARK = "@@TOOLSMITH@@";

const HARNESS = `
import { createApi } from "./api.mjs";
const { baseUrl, args } = JSON.parse(process.argv[2]);
let out;
try {
  const tool = await import("./tool.mjs");
  if (typeof tool.run !== "function") throw new Error("The module must export a function called run.");
  out = { ok: true, value: (await tool.run(args, createApi(baseUrl))) ?? null };
} catch (e) {
  out = { ok: false, error: String(e?.message ?? e) };
}
console.log("${MARK}" + JSON.stringify(out));
`;

/**
 * Step 3: run generated code away from the rest of the program.
 *
 * docker:  real isolation. Read-only, no privileges, limited memory and CPU.
 * process: a separate Node process that can't write files or start programs.
 *          It is weaker: use it for the demo, not for code you don't trust.
 */
export async function runInSandbox(code: string, args: unknown, baseUrl: string, mode: SandboxMode): Promise<RunOutcome> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "toolsmith-")));
  try {
    await writeFile(join(dir, "tool.mjs"), code);
    await copyFile(new URL("./apiClient.mjs", import.meta.url), join(dir, "api.mjs"));
    await writeFile(join(dir, "harness.mjs"), HARNESS);

    if (mode === "docker") {
      // Inside a container, "localhost" is the container itself.
      const url = baseUrl.replace(/\/\/(localhost|127\.0\.0\.1)/, "//host.docker.internal");
      return await exec("docker", [
        "run", "--rm", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--memory=256m", "--cpus=1", "--pids-limit=64", "--user=1000:1000",
        "--add-host=host.docker.internal:host-gateway",
        "-v", `${dir}:/work:ro`, "-w", "/work", "node:22-alpine",
        "node", "harness.mjs", JSON.stringify({ baseUrl: url, args }),
      ]);
    }
    return await exec(process.execPath, [
      "--permission", `--allow-fs-read=${dir}`, "--disable-warning=ExperimentalWarning",
      // Newer Node versions also block network access unless it is allowed.
      ...(process.allowedNodeEnvironmentFlags.has("--allow-net") ? ["--allow-net"] : []),
      join(dir, "harness.mjs"), JSON.stringify({ baseUrl, args }),
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function exec(cmd: string, args: string[]): Promise<RunOutcome> {
  return new Promise((resolve) => {
    // Pass only PATH, so generated code never sees your API keys.
    const env = { PATH: process.env.PATH ?? "" };
    execFile(cmd, args, { env, timeout: TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: 5_000_000 }, (err, stdout, stderr) => {
      const line = stdout.split("\n").findLast((l) => l.startsWith(MARK));
      if (line) return resolve(JSON.parse(line.slice(MARK.length)));
      if (err?.killed) return resolve({ ok: false, error: `Stopped after ${TIMEOUT_MS / 1000} seconds.` });
      resolve({ ok: false, error: (stderr || err?.message || "No result was returned.").slice(0, 1500) });
    });
  });
}
