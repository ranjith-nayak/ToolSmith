export async function run({ city }, api) {
  return api.request({ path: "/search", query: { q: city } });
}
