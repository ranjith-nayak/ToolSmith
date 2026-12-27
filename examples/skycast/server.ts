import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const CITIES = [
  { name: "Mumbai", lat: 19.08, lon: 72.88, tempC: 29, sky: "humid", rain: [80, 60, 20] },
  { name: "London", lat: 51.51, lon: -0.13, tempC: 8, sky: "overcast", rain: [55, 70, 40] },
];

/** A small made-up weather API, so the demo needs no internet and no key. */
export async function startSkyCast(): Promise<{ url: string; close: () => void }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const q = url.searchParams;
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const byName = (n: string | null) => CITIES.filter((c) => n && c.name.toLowerCase().includes(n.toLowerCase()));

    if (url.pathname === "/search") {
      return send(200, { matches: byName(q.get("q")).map(({ name, lat, lon }) => ({ name, lat, lon })) });
    }
    if (url.pathname === "/current") {
      const city = byName(q.get("city"))[0];
      return city ? send(200, { city: city.name, tempC: city.tempC, sky: city.sky }) : send(404, { error: "city not found" });
    }
    if (url.pathname === "/forecast") {
      if (!q.has("lat") || !q.has("lon")) return send(400, { error: "lat and lon are required" });
      const city = CITIES.find((c) => Math.abs(c.lat - Number(q.get("lat"))) < 0.5 && Math.abs(c.lon - Number(q.get("lon"))) < 0.5);
      return city
        ? send(200, { days: city.rain.map((rainChance, i) => ({ day: i + 1, rainChance })) })
        : send(404, { error: "no forecast for that place" });
    }
    send(404, { error: "not found" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
