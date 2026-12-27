export interface Auth { in: "header" | "query"; name: string; value: string }
export interface ApiRequest { method?: string; path: string; query?: Record<string, unknown>; body?: unknown }
export function send(url: URL | string, init: { method?: string; headers?: Record<string, string>; body?: string }, auth?: Auth): Promise<Response>;
export function resolveInside(baseUrl: string, path: string): URL;
export function createApi(baseUrl: string, auth?: Auth): { request(r: ApiRequest): Promise<unknown> };
