export interface EvalRow { name: string; tools: number; first: number; final: number; loose?: number; error?: string }

const pct = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : "n/a");

export function toMarkdown(rows: EvalRow[], model: string, date: Date): string {
  const sum = (k: "tools" | "first" | "final") => rows.reduce((n, r) => n + r[k], 0);
  const failed = rows.filter((r) => r.error);
  return `# Results

Model: ${model}. Date: ${date.toISOString().slice(0, 10)}. APIs: ${rows.length}.

- Passed first time: **${pct(sum("first"), sum("tools"))}** (${sum("first")} of ${sum("tools")} tools)
- Passed after self-repair: **${pct(sum("final"), sum("tools"))}** (${sum("final")} of ${sum("tools")} tools)
- Of those, passed with a lighter check (a real, non-empty answer, but no field name to confirm): ${rows.reduce((n, r) => n + (r.loose ?? 0), 0)}
- APIs where no tools could be built: ${failed.length}

| API | Tools | First time | After repair |
|---|---|---|---|
${rows.map((r) => `| ${r.name} | ${r.tools} | ${r.first} | ${r.final} |`).join("\n")}
${failed.length ? `\n## Failures\n\n${failed.map((r) => `- ${r.name}: ${r.error}`).join("\n")}\n` : ""}`;
}
