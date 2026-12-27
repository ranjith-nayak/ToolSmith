import { ChatLLM } from "./llm.ts";
import { loadEnv } from "./setup.ts";

// Checks the AI model settings with one tiny request. It never prints the key.
const outside = process.env.LLM_API_KEY;
loadEnv();
const { LLM_BASE_URL: base = "", LLM_API_KEY: key = "", LLM_MODEL: model = "" } = process.env;

async function ask(label: string, url: string, init: RequestInit): Promise<boolean> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    const text = (await res.text()).replaceAll(key, "[key hidden]").replace(/\s+/g, " ");
    console.log(`${label}: ${res.ok ? "WORKS" : `FAILED ${res.status} ${text.slice(0, 400)}`}`);
    return res.ok;
  } catch (e) {
    console.log(`${label}: FAILED ${(e as Error).message}`);
    return false;
  }
}

if (!ChatLLM.isConfigured()) {
  console.log("One of the LLM_ lines in .env is empty.");
  process.exitCode = 1;
} else {
  console.log(`Model: ${model}`);
  console.log(`Key: ${key.length} characters${key === "your-new-key" ? ", STILL THE PLACEHOLDER" : ""}`);
  if (outside && outside !== key) console.log("Note: Windows also had a different LLM_API_KEY. ToolSmith now ignores it and uses .env.");
  const json = { "content-type": "application/json" };
  const ok = await ask("Model request", `${base.replace(/\/$/, "")}/chat/completions`, {
    method: "POST", headers: { ...json, authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply with the word ok." }] }),
  });
  if (!ok && base.includes("generativelanguage.googleapis.com")) {
    await ask("Google's own method", `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST", headers: { ...json, "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Reply with the word ok." }] }] }),
    });
  }
  if (!ok) process.exitCode = 1;
}
