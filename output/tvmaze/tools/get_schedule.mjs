export async function run(args, api) {
  const query = {};
  if (args.country) {
    query.country = args.country;
  }
  if (args.date) {
    query.date = args.date;
  }
  return await api.request({
    method: 'GET',
    path: '/schedule',
    query
  });
}