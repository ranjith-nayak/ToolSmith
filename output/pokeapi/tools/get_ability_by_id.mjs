export async function run(args, api) {
  return await api.request({
    method: 'GET',
    path: `/ability/${encodeURIComponent(args.id)}/`
  });
}