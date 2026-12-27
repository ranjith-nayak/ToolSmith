export async function run(args, api) {
  return await api.request({
    method: 'GET',
    path: `/shows/${encodeURIComponent(args.id)}/cast`
  });
}