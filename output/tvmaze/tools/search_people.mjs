export async function run(args, api) {
  return await api.request({
    method: 'GET',
    path: '/search/people',
    query: { q: args.q }
  });
}