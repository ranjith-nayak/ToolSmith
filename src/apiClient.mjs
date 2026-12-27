// The only way generated tools reach the outside world.
// This file is also copied into the sandbox and into every finished MCP server.

/** Join a path to the base URL, refusing anything that points somewhere else. */
export function resolveInside(baseUrl, path) {
  const root = new URL(baseUrl.endsWith("/") ? baseUrl : baseUrl + "/");
  const url = new URL(String(path).replace(/^\/+/, ""), root);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) {
    throw new Error("Tools may only call their own API.");
  }
  return url;
}

/** fetch() that follows redirects itself, so a key is never sent to another site. */
export async function send(url, init = {}, auth) {
  let target = new URL(url);
  const home = target.origin;
  const method = init.method ?? "GET";
  for (let hop = 0; hop < 6; hop++) {
    const headers = { "user-agent": "ToolSmith/1.0", ...init.headers };
    const final = new URL(target);
    if (auth && target.origin === home) {
      if (auth.in === "query") final.searchParams.set(auth.name, auth.value);
      else headers[auth.name] = auth.value;
    }
    const res = await fetch(final, { method, headers, body: init.body, redirect: "manual", signal: AbortSignal.timeout(15000) });
    const next = res.headers.get("location");
    if (method !== "GET" || !next || ![301, 302, 303, 307, 308].includes(res.status)) return res;
    target = new URL(next, target);
  }
  throw new Error("Too many redirects.");
}

export function createApi(baseUrl, auth) {
  return {
    async request({ method = "GET", path, query = {}, body }) {
      const url = resolveInside(baseUrl, path);
      for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
      const shown = `${method} /${String(path).replace(/^\/+/, "")}${url.search}`;
      const res = await send(url, {
        method,
        headers: body ? { "content-type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      }, auth);
      const text = await res.text();
      if (!res.ok) throw new Error(`${shown} returned ${res.status}: ${text.slice(0, 500)}`);
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`${shown} did not return JSON. It started with: ${text.slice(0, 200)}`);
      }
    },
  };
}
