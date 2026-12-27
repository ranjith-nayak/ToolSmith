export function createApi(baseUrl) {
  const root = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
  return {
    async request({ method = "GET", path, query = {}, body }) {
      const url = new URL(String(path).replace(/^\/+/, ""), root);
      if (url.origin !== new URL(root).origin) throw new Error("Tools may only call their own API.");
      for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
      const res = await fetch(url, {
        method,
        headers: body ? { "content-type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(method + " " + url.pathname + url.search + " returned " + res.status + ": " + text.slice(0, 500));
      return JSON.parse(text);
    },
  };
}
