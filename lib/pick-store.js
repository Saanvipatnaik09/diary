'use strict';
/* Redis if Upstash settings exist (Vercel sets KV_REST_API_* when you add Upstash), otherwise SQLite. */
module.exports = function pickStore(dataDir) {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) return { store: require('./redis-store')(url, token), kind: 'redis' };
  if (process.env.VERCEL) throw new Error('No database connected. Add Upstash Redis to this Vercel project (Storage tab).');
  return { store: require('./sqlite-store')(dataDir), kind: 'sqlite' };
};
