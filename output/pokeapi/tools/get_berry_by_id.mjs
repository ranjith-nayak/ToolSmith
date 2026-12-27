export async function run(args, api) {
  return await api.request({
    method: 'GET',
    path: `/berry/${encodeURIComponent(args.id)}/`
  });
}