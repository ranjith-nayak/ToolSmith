import type { z } from "zod";
import type { LLM, Task } from "../../src/llm.ts";

const city = { name: "city", type: "string", required: true, description: "City name" };
const ACTIONS = [
  { name: "search_city", description: "Find a place by name", endpoint: "GET /search", params: [city], exampleArgs: { city: "Mumbai" }, expectInResult: ["lat", "lon"] },
  { name: "get_current", description: "Get the weather right now", endpoint: "GET /current", params: [city], exampleArgs: { city: "Mumbai" }, expectInResult: ["tempC"] },
  { name: "get_forecast", description: "Get the chance of rain for the coming days", endpoint: "GET /forecast", params: [city], exampleArgs: { city: "Mumbai" }, expectInResult: ["rainChance"] },
];
const CODE: Record<string, string> = {
  search_city: `export async function run({ city }, api) {\n  return api.request({ path: "/search", query: { q: city } });\n}\n`,
  get_current: `export async function run({ city }, api) {\n  return api.request({ path: "/current", query: { city } });\n}\n`,
  // Wrong on purpose: the docs say forecasts need coordinates.
  get_forecast: `export async function run({ city }, api) {\n  return api.request({ path: "/forecast", query: { city } });\n}\n`,
};
// First repair is better but still wrong. Its error leads to the second, correct one.
const REPAIR_1 = `export async function run({ city }, api) {\n  const place = await api.request({ path: "/search", query: { q: city } });\n  return api.request({ path: "/forecast", query: { lat: place.lat, lon: place.lon } });\n}\n`;
const REPAIR_2 = `export async function run({ city }, api) {\n  const { matches } = await api.request({ path: "/search", query: { q: city } });\n  if (!matches.length) throw new Error("City not found: " + city);\n  const { lat, lon } = matches[0];\n  return api.request({ path: "/forecast", query: { lat, lon } });\n}\n`;

/** Stands in for a real model with fixed replies, so the demo is free and repeatable. */
export class ScriptedLLM implements LLM {
  calls: { task: Task; user: string }[] = [];
  async json<T>(task: Task, schema: z.ZodType<T>, _system: string, user: string): Promise<T> {
    this.calls.push({ task, user });
    if (task === "extract") return schema.parse({ actions: ACTIONS });
    if (task === "generate") {
      const name = ACTIONS.find((a) => user.includes(`"name": "${a.name}"`))!.name;
      return schema.parse({ code: CODE[name] });
    }
    // It can only help if the prompt shows it what went wrong and the code that did it.
    if (user.includes("returned 400") && user.includes("query: { city }")) return schema.parse({ code: REPAIR_1 });
    if (user.includes("place.lat") && user.includes("returned 400")) return schema.parse({ code: REPAIR_2 });
    return schema.parse({ code: CODE.get_forecast });
  }
}
