export async function run({ city }, api) {
  const { matches } = await api.request({ path: "/search", query: { q: city } });
  if (!matches.length) throw new Error("City not found: " + city);
  const { lat, lon } = matches[0];
  return api.request({ path: "/forecast", query: { lat, lon } });
}
