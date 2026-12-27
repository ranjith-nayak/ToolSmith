export async function run({ city }, api) {
  return api.request({ path: "/current", query: { city } });
}
