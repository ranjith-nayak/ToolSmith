import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv, promisify } from "node:util";
import type { Auth } from "./apiClient.mjs";

/** Read .env. Its values win over any set elsewhere on the computer, so the file is always the truth. */
export function loadEnv(): void {
  if (existsSync(".env")) Object.assign(process.env, parseEnv(readFileSync(".env", "utf8")));
}

export async function dockerRunning(): Promise<boolean> {
  return promisify(execFile)("docker", ["info"], { timeout: 10_000 }).then(() => true, () => false);
}

export const isValidName = (name: string) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(name);

export function authFromEnv(where: "header" | "query" | undefined, name: string | undefined): Auth | undefined {
  if (!where || !name) return undefined;
  if (!process.env.API_KEY) throw new Error("Set API_KEY in .env to use an API that needs a key.");
  return { in: where, name, value: process.env.API_KEY };
}
