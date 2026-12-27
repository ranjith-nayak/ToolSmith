import { z } from "zod";

export type Task = "extract" | "generate" | "repair";

export interface LLM {
  /** Ask for JSON and get back a value that is guaranteed to match the schema. */
  json<T>(task: Task, schema: z.ZodType<T>, system: string, user: string): Promise<T>;
}

/** Works with any provider that offers an OpenAI-compatible endpoint. */
export class ChatLLM implements LLM {
  /** Called when the provider asks us to slow down, with the wait in seconds. */
  onWait?: (seconds: number) => void;

  constructor(private baseUrl: string, private apiKey: string, private model: string, private timeoutMs = 60_000) {}

  static isConfigured(): boolean {
    return Boolean(process.env.LLM_BASE_URL && process.env.LLM_API_KEY && process.env.LLM_MODEL);
  }

  static fromEnv(): ChatLLM {
    const { LLM_BASE_URL, LLM_API_KEY, LLM_MODEL } = process.env;
    if (!LLM_BASE_URL || !LLM_API_KEY || !LLM_MODEL) {
      throw new Error("Set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL in .env (see .env.example).");
    }
    return new ChatLLM(LLM_BASE_URL.replace(/\/$/, ""), LLM_API_KEY, LLM_MODEL);
  }

  async json<T>(_task: Task, schema: z.ZodType<T>, system: string, user: string): Promise<T> {
    const shape = JSON.stringify(z.toJSONSchema(schema));
    const messages = [
      { role: "system", content: `${system}\n\nReply with only JSON matching this schema:\n${shape}` },
      { role: "user", content: user },
    ];
    let lastError = "";
    let waits = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await this.send(messages);
      if ("retry" in reply) {
        if (waits >= 5) throw new Error(`LLM request failed: ${reply.retry}`);
        // Busy, rate limited or timed out: wait longer each time, then ask again.
        const ms = Math.min(reply.after ? reply.after * 1000 : 2000 * 2 ** waits, 60_000);
        this.onWait?.(Math.ceil(ms / 1000));
        await new Promise((r) => setTimeout(r, ms));
        waits++;
        attempt--;
        continue;
      }
      const text = reply.text;
      try {
        return schema.parse(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
      } catch (e) {
        lastError = String(e);
        messages.push({ role: "assistant", content: text });
        messages.push({ role: "user", content: `That was not valid: ${lastError}\nReply again with only the JSON.` });
      }
    }
    throw new Error(`The model did not return valid JSON: ${lastError}`);
  }

  /** One request. Problems that may pass by themselves come back as `retry`; the rest throw. */
  private async send(messages: unknown[]): Promise<{ text: string } | { retry: string; after?: number }> {
    let res: Response;
    let raw: string;
    try {
      res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ model: this.model, messages }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      raw = await res.text();
    } catch (e) {
      return { retry: (e as Error).message };
    }
    if (res.status === 429 || res.status >= 500) {
      const after = Number(res.headers.get("retry-after"));
      return { retry: `${res.status} ${raw.slice(0, 300)}`, after: after > 0 ? after : undefined };
    }
    if (!res.ok) throw new Error(`LLM request failed: ${res.status} ${raw.slice(0, 300)}`);
    const body = JSON.parse(raw) as { choices: { message: { content: string } }[] };
    return { text: body.choices[0]?.message.content ?? "" };
  }
}
