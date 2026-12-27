export async function run(args, api) {
  const { limit, offset } = args;
  const query = {};
  if (limit !== undefined) query.limit = limit;
  if (offset !== undefined) query.offset = offset;

  return await api.request({
    method: 'GET',
    path: '/evolution-chain/',
    query
  });
}