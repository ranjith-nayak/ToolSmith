import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolveInside, send, type Auth } from "./apiClient.mjs";

export interface Proxy {
  /** The address generated code uses in place of the real API. */
  url: string;
  /** What the API really sent back, one entry per successful call. */
  responses: string[];
  close(): void;
}

/**
 * Remove the key from a response, in every form an API is likely to repeat it:
 * as sent, without its "Bearer" prefix, and encoded inside a link or JSON string.
 */
function hideKey(text: string, key: string): string {
  const forms = [key, key.trim().split(/\s+/).at(-1)!].flatMap((k) => {
    const encoded = [encodeURIComponent(k), new URLSearchParams({ k }).toString().slice(2)];
    const json = JSON.stringify(k).slice(1, -1);
    return [k, ...encoded, ...encoded.map((e) => e.replace(/%../g, (h) => h.toLowerCase())), json, json.replaceAll("/", "\\/")];
  });
  // Longest first, so a short form can't leave part of a longer one behind.
  return [...new Set(forms)].filter(Boolean).sort((a, b) => b.length - a.length)
    .reduce((t, form) => t.replaceAll(form, "[hidden]"), text);
}

/**
 * Sits between the sandbox and the real API, for three reasons:
 *  - it adds the API key itself, so generated code never sees the key
 *  - it blocks write requests, so testing can't change real data
 *  - it records what the API really returned, which exposes tools that fake their answer
 */
export async function startProxy(opts: { baseUrl: string; auth?: Auth; allowWrites?: boolean; docker?: boolean }): Promise<Proxy> {
  const token = randomBytes(16).toString("hex");
  const prefix = `/${token}/`;
  const responses: string[] = [];

  const server = createServer(async (req, res) => {
    const reply = (status: number, body: string, type = "application/json") => {
      res.writeHead(status, { "content-type": type });
      res.end(body);
    };
    try {
      if (!req.url?.startsWith(prefix)) return reply(404, "{}");
      const method = req.method ?? "GET";
      if (method !== "GET" && !opts.allowWrites) {
        return reply(403, JSON.stringify({ error: `ToolSmith blocked a ${method} request. Use --allow-writes to permit it.` }));
      }
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = Buffer.concat(chunks).toString();
      const upstream = await send(
        resolveInside(opts.baseUrl, req.url.slice(prefix.length)),
        { method, headers: body ? { "content-type": "application/json" } : {}, body: body || undefined },
        opts.auth,
      );
      let text = await upstream.text();
      if (opts.auth) text = hideKey(text, opts.auth.value);
      if (upstream.ok) responses.push(text);
      reply(upstream.status, text, upstream.headers.get("content-type") ?? "text/plain");
    } catch (e) {
      reply(502, JSON.stringify({ error: `Could not reach the API: ${(e as Error).message}` }));
    }
  });
  // Docker on Linux reaches the host through its network address, not localhost.
  const host = opts.docker && process.platform === "linux" ? "0.0.0.0" : "127.0.0.1";
  await new Promise<void>((ok, fail) => { server.once("error", fail); server.listen(0, host, ok); });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}${prefix}`,
    responses,
    close: () => { server.close(); server.closeAllConnections(); },
  };
}
