/* The diary on Cloudflare Workers: pages come from public/, the API lives here, data lives in D1 (free SQLite). */
const COOKIE = 'diary_session';
const DAYS_90 = 90 * 864e5;
const enc = new TextEncoder();

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...headers } });
function cookieOf(req) {
  const m = (req.headers.get('Cookie') || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  return m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : '';
}
async function loggedIn(req, env) {
  if (!env.DIARY_PASSWORD) return true;
  const t = cookieOf(req);
  if (!t.includes('.')) return false;
  const [exp, sig] = t.split('.');
  return Number(exp) > Date.now() && same(sig || '', await hmac(env.SESSION_SECRET, exp));
}

let ready;
function init(env) {
  if (!ready) ready = env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY, json TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS images (name TEXT PRIMARY KEY, mime TEXT NOT NULL, b64 TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS attempts (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, t INTEGER NOT NULL)')
  ]).catch((e) => { ready = null; throw e; });
  return ready;
}
function b64(buf) { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function handle(req, env, url) {
  const p = url.pathname, m = req.method;
  if (env.DIARY_PASSWORD && !env.SESSION_SECRET) return json({ error: 'Set SESSION_SECRET too' }, 500);
  if (env.DIARY_PASSWORD && env.DIARY_PASSWORD.length < 8) return json({ error: 'DIARY_PASSWORD is too short' }, 500);
  await init(env);

  if (p === '/api/login' && m === 'POST') {
    if (!env.DIARY_PASSWORD) return json({ ok: true });
    const ip = req.headers.get('CF-Connecting-IP') || 'x', now = Date.now();
    const a = await env.DB.prepare('SELECT n, t FROM attempts WHERE ip = ?').bind(ip).first();
    if (a && now - a.t < 15 * 60e3 && a.n >= 5) return json({ error: 'Too many tries. Wait 15 minutes.' }, 429);
    let body = {}; try { body = await req.json(); } catch (e) {}
    const given = await hmac('login', String(body.password || '')), want = await hmac('login', env.DIARY_PASSWORD);
    if (!same(given, want)) {
      const n = a && now - a.t < 15 * 60e3 ? a.n + 1 : 1;
      await env.DB.prepare('INSERT INTO attempts (ip, n, t) VALUES (?, ?, ?) ON CONFLICT(ip) DO UPDATE SET n = excluded.n, t = excluded.t').bind(ip, n, now).run();
      return json({ error: 'Wrong password.' }, 401);
    }
    await env.DB.prepare('DELETE FROM attempts WHERE ip = ?').bind(ip).run();
    const exp = String(now + DAYS_90), token = exp + '.' + await hmac(env.SESSION_SECRET, exp);
    return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${DAYS_90 / 1000}` });
  }
  if (p === '/api/logout' && m === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; HttpOnly; Secure; Path=/; Max-Age=0` });

  if (!(await loggedIn(req, env))) return json({ error: 'login' }, 401);

  if (p === '/api/state' && m === 'GET') {
    const [mm, dd] = await env.DB.batch([env.DB.prepare('SELECT json FROM meta WHERE id = 1'), env.DB.prepare('SELECT date, json FROM days')]);
    const days = {}; for (const r of dd.results) days[r.date] = JSON.parse(r.json);
    return json({ meta: mm.results[0] ? JSON.parse(mm.results[0].json) : null, days });
  }
  if (p === '/api/meta' && m === 'PUT') {
    const txt = await req.text();
    if (txt.length > 1e6) return json({ error: 'too big' }, 413);
    let o; try { o = JSON.parse(txt); } catch (e) {}
    if (!o || typeof o !== 'object' || Array.isArray(o)) return json({ error: 'bad body' }, 400);
    await env.DB.prepare('INSERT INTO meta (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json').bind(txt).run();
    return json({ ok: true });
  }
  let r = p.match(/^\/api\/days\/(\d{4}-\d{2}-\d{2})$/);
  if (r && DATE.test(r[1])) {
    if (m === 'PUT') {
      const txt = await req.text();
      if (txt.length > 2e5) return json({ error: 'too big' }, 413);
      let o; try { o = JSON.parse(txt); } catch (e) {}
      if (!o || typeof o !== 'object') return json({ error: 'bad body' }, 400);
      await env.DB.prepare('INSERT INTO days (date, json) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET json = excluded.json').bind(r[1], txt).run();
      return json({ ok: true });
    }
    if (m === 'DELETE') { await env.DB.prepare('DELETE FROM days WHERE date = ?').bind(r[1]).run(); return json({ ok: true }); }
  }
  if (p === '/api/upload' && m === 'POST') {
    const mime = (req.headers.get('Content-Type') || '').split(';')[0], ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
    if (!ext) return json({ error: 'no image' }, 400);
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 1.5e6) return json({ error: 'Image too big' }, 413);
    const name = crypto.randomUUID() + '.' + ext;
    await env.DB.prepare('INSERT INTO images (name, mime, b64) VALUES (?, ?, ?)').bind(name, mime, b64(buf)).run();
    return json({ url: '/uploads/' + name });
  }
  r = p.match(/^\/uploads\/([a-f0-9-]+\.(?:jpg|png|webp))$/);
  if (r && m === 'GET') {
    const row = await env.DB.prepare('SELECT mime, b64 FROM images WHERE name = ?').bind(r[1]).first();
    if (!row) return new Response('Not found', { status: 404 });
    return new Response(unb64(row.b64), { headers: { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
  }
  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) {
      try { return await handle(req, env, url); } catch (e) { console.error(e); return json({ error: 'server' }, 500); }
    }
    return env.ASSETS.fetch(req);
  }
};
