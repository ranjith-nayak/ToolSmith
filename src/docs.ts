import { readFile } from "node:fs/promises";

/** Load docs from a URL or a local file and reduce them to plain text. */
export async function loadDocs(source: string): Promise<string> {
  let text: string;
  if (/^https?:\/\//.test(source)) {
    const res = await fetch(source, { headers: { "user-agent": "ToolSmith/1.0" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Could not load docs: ${res.status} from ${source}. If the page opens in your browser, it may need JavaScript: save its text to a file and use that, or link to an OpenAPI file.`);
    text = await res.text();
    if (res.headers.get("content-type")?.includes("html")) text = htmlToText(text);
  } else {
    text = await readFile(source, "utf8");
  }
  if (!text.trim()) throw new Error("The docs are empty. Pages built with JavaScript may need to be saved to a file first.");
  return text;
}

/** Split docs into pieces of about `size` characters, breaking at blank lines or headings. */
export function chunkDocs(text: string, size = 2500): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const block of text.split(/\n(?=#{1,4} )|\n\s*\n/)) {
    for (let i = 0; i < block.length || i === 0; i += size) {
      const part = block.slice(i, i + size);
      if (current && current.length + part.length > size) {
        chunks.push(current);
        current = "";
      }
      current += (current ? "\n\n" : "") + part;
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks;
}

const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * Find the parts of the docs that matter for a query (BM25 ranking).
 * Keyword search suits API docs well, because endpoints and parameters are
 * exact names, and it needs no embedding model or database.
 */
export function searchDocs(chunks: string[], query: string, maxChars = 12_000): string {
  if (chunks.join("\n\n").length <= maxChars) return chunks.join("\n\n");
  const docs = chunks.map(words);
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length;
  const terms = [...new Set(words(query))];
  const df = new Map(terms.map((t) => [t, docs.filter((d) => d.includes(t)).length]));
  const ranked = docs.map((d, index) => {
    let score = 0;
    for (const t of terms) {
      const tf = d.filter((w) => w === t).length;
      const n = df.get(t)!;
      if (tf) score += Math.log(1 + (docs.length - n + 0.5) / (n + 0.5)) * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * d.length / avg));
    }
    return { index, score };
  }).sort((a, b) => b.score - a.score);
  const keep = new Set([0]); // The opening usually explains the base URL and formats.
  let used = chunks[0].length;
  for (const { index, score } of ranked) {
    if (score <= 0 || keep.has(index) || used + chunks[index].length > maxChars) continue;
    keep.add(index);
    used += chunks[index].length;
  }
  return [...keep].sort((a, b) => a - b).map((i) => chunks[i]).join("\n\n");
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|nav|footer)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|pre)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}
