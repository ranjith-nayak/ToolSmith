export async function run(args, api) {
  const { id } = args;
  return await api.request({
    method: "GET",
    path: `/shows/${encodeURIComponent(id)}/episodes`
  });
}