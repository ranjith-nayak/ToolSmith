import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { startSkyCast } from "../examples/skycast/server.ts";
import { ScriptedLLM } from "../examples/skycast/scriptedLLM.ts";
import { loadDocs } from "./docs.ts";
import { emitServer } from "./emit.ts";
import { ChatLLM } from "./llm.ts";
import { runPipeline } from "./pipeline.ts";
import { authFromEnv, dockerRunning, isValidName, loadEnv } from "./setup.ts";

const BuildSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("demo") }),
  z.object({
    mode: z.literal("real"),
    docs: z.string().min(1, "Add a link to the docs."),
    api: z.url({ protocol: /^https?$/, error: "The API address must start with http:// or https://." }),
    name: z.string().refine(isValidName, "The name can use lowercase letters, numbers and hyphens."),
    sandbox: z.enum(["docker", "process"]),
    authIn: z.enum(["none", "header", "query"]),
    authName: z.string(),
  }),
]);

const started = new Date().toISOString();

async function build(input: z.infer<typeof BuildSchema>, send: (event: unknown) => void): Promise<void> {
  loadEnv(); // Read again each time, so a changed key works without a restart.
  const demoApi = input.mode === "demo" ? await startSkyCast() : undefined;
  try {
    const job = input.mode === "demo"
      ? { llm: new ScriptedLLM(), docs: "examples/skycast/docs.md", api: demoApi!.url, name: "skycast-demo", sandbox: "process" as const, auth: undefined }
      : { llm: ChatLLM.fromEnv(), docs: input.docs, api: input.api, name: input.name, sandbox: input.sandbox,
          auth: input.authIn === "none" ? undefined : authFromEnv(input.authIn, input.authName) };
    if (job.llm instanceof ChatLLM) job.llm.onWait = (seconds) => send({ type: "waiting", seconds });
    if (job.sandbox === "docker" && !(await dockerRunning())) throw new Error("Docker isn't running. Start it and try again.");
    const reports = await runPipeline({
      llm: job.llm, docs: await loadDocs(job.docs), baseUrl: job.api, sandbox: job.sandbox, auth: job.auth, onEvent: send,
    });
    const passed = reports.filter((r) => r.result.passed).length;
    const file = passed ? resolve(await emitServer(`output/${job.name}`, job.name, job.api, reports, job.auth)) : null;
    const config = file && {
      mcpServers: { [job.name]: { command: "node", args: [file], ...(job.auth ? { env: { API_KEY: "your key here" } } : {}) } },
    };
    send({ type: "done", passed, total: reports.length, file, config, demo: input.mode === "demo" });
  } finally {
    demoApi?.close();
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 20_000) throw new Error("Request too large.");
  }
  return text;
}

/** The web interface. It runs on your computer only and is not meant to be put online as it is. */
export async function startWeb(port: number): Promise<{ url: string; close: () => void }> {
  let busy = false;
  const server = createServer(async (req, res) => {
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const { port: actual } = server.address() as AddressInfo;
    const hosts = [`localhost:${actual}`, `127.0.0.1:${actual}`];
    const origin = req.headers.origin;
    // Stops other websites open in your browser from starting builds.
    if (!hosts.includes(req.headers.host ?? "") || (origin && !hosts.some((h) => origin === `http://${h}`))) {
      return json(403, { error: "Not allowed." });
    }
    try {
      if (req.method === "GET" && req.url === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(await readFile(new URL("../web/index.html", import.meta.url)));
      }
      if (req.method === "GET" && req.url === "/api/status") {
        loadEnv();
        return json(200, { model: ChatLLM.isConfigured(), docker: await dockerRunning(), started });
      }
      if (req.method === "POST" && req.url === "/api/build") {
        if (busy) return json(409, { error: "A build is already running." });
        busy = true;
        try {
          const input = BuildSchema.safeParse(JSON.parse(await readBody(req)));
          if (!input.success) return json(400, { error: input.error.issues[0].message });
          res.writeHead(200, { "content-type": "application/x-ndjson" });
          const send = (event: unknown) => res.write(`${JSON.stringify(event)}\n`);
          try { await build(input.data, send); }
          catch (e) { send({ type: "error", message: (e as Error).message }); }
          return res.end();
        } finally {
          busy = false;
        }
      }
      json(404, { error: "Not found." });
    } catch (e) {
      if (!res.headersSent) json(400, { error: (e as Error).message });
      else res.end();
    }
  });
  await new Promise<void>((ok, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", ok); });
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    close: () => { server.close(); server.closeAllConnections(); },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv();
  const port = Number(process.env.PORT ?? 4321);
  try {
    const { url } = await startWeb(port);
    console.log(`ToolSmith is running. Open ${url}`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
    console.error(`NOT STARTED: an older ToolSmith is still using port ${port}. Close its terminal, then try again.`);
    process.exitCode = 1;
  }
}
