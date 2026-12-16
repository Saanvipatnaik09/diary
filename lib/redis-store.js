'use strict';
/* Storage on Upstash Redis (free tier), used on Vercel. Talks to its REST API with plain fetch, no packages.
   Entries live in a hash "days" (date -> json), the rest in "meta", photos in a hash "img" (name -> "mime|base64"). */
module.exports = function redisStore(url, token) {
  url = url.replace(/\/$/, '');
  async function pipe(cmds) {
    const r = await fetch(url + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
    if (!r.ok) throw new Error('Upstash ' + r.status);
    const out = await r.json();
    out.forEach((o) => { if (o.error) throw new Error('Upstash: ' + o.error); });
    return out.map((o) => o.result);
  }
  return {
    async getState() {
      const [meta, flat] = await pipe([['GET', 'meta'], ['HGETALL', 'days']]);
      const days = {};
      for (let i = 0; i < (flat || []).length; i += 2) days[flat[i]] = JSON.parse(flat[i + 1]);
      return { meta: meta ? JSON.parse(meta) : null, days };
    },
    async putMeta(json) { await pipe([['SET', 'meta', json]]); },
    async putDay(date, json) { await pipe([['HSET', 'days', date, json]]); },
    async delDay(date) { await pipe([['HDEL', 'days', date]]); },
    async putImage(name, buf, mime) { await pipe([['HSET', 'img', name, mime + '|' + buf.toString('base64')]]); },
    async getImage(name) {
      const [v] = await pipe([['HGET', 'img', name]]);
      if (!v) return null;
      const i = v.indexOf('|');
      return { mime: v.slice(0, i), buf: Buffer.from(v.slice(i + 1), 'base64') };
    }
  };
};
