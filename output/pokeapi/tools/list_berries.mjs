export async function run(args, api) {
  const query = {};
  if (args.limit !== undefined) query.limit = args.limit;
  if (args.offset !== undefined) query.offset = args.offset;
  
  return await api.request({
    method: 'GET',
    path: '/berry/',
    query
  });
}