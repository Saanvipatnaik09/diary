'use strict';
/* The diary's web app, independent of where data is stored.
   Used by server.js (your computer, SQLite) and api/index.js (Vercel, Upstash Redis). */
const express = require('express');
const crypto = require('crypto');
const path = require('path');

function createApp(store, { password, secret, serveStatic }) {
  if (password && password.length < 8) throw new Error('DIARY_PASSWORD must be at least 8 characters (or leave it unset for no password).');
  if (password && !secret) throw new Error('SESSION_SECRET is needed when DIARY_PASSWORD is set.');

  const COOKIE = 'diary_session';
  const DAYS_90 = 90 * 864e5;
  const sign = (v) => crypto.createHmac('sha256', secret).update(v).digest('hex');
  const makeToken = () => { const exp = String(Date.now() + DAYS_90); return exp + '.' + sign(exp); };
  function validToken(t) {
    if (!t || t.indexOf('.') < 0) return false;
    const [exp, sig] = t.split('.');
    const good = sign(exp);
    if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return false;
    return Number(exp) > Date.now();
  }
  const cookieOf = (req) => {
    const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
    return m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : '';
  };
  const attempts = new Map(); /* five wrong tries, then a 15 minute pause (per server instance) */
  const tooMany = (ip) => { const a = attempts.get(ip); if (!a) return false; if (Date.now() - a.t > 15 * 60e3) { attempts.delete(ip); return false; } return a.n >= 5; };
  const fail = (ip) => { const a = attempts.get(ip) || { n: 0, t: Date.now() }; a.n++; a.t = Date.now(); attempts.set(ip, a); };
  const requireAuth = (req, res, next) => (!password || validToken(cookieOf(req))) ? next() : res.status(401).json({ error: 'login' });
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error(e); res.status(500).json({ error: 'server' }); });

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' }); next(); });

  app.post('/api/login', express.json({ limit: '2kb' }), (req, res) => {
    if (!password) return res.json({ ok: true });
    const ip = req.ip;
    if (tooMany(ip)) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
    const given = Buffer.from(String((req.body && req.body.password) || ''));
    const want = Buffer.from(password);
    if (!(given.length === want.length && crypto.timingSafeEqual(given, want))) { fail(ip); return res.status(401).json({ error: 'Wrong password.' }); }
    attempts.delete(ip);
    res.set('Set-Cookie', `${COOKIE}=${encodeURIComponent(makeToken())}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${DAYS_90 / 1000}${req.secure ? '; Secure' : ''}`);
    res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => { res.set('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; Max-Age=0`); res.json({ ok: true }); });

  const api = express.Router();
  api.use(requireAuth);
  api.get('/state', wrap(async (req, res) => res.json(await store.getState())));
  api.put('/meta', express.json({ limit: '1mb' }), wrap(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'bad body' });
    await store.putMeta(JSON.stringify(req.body)); res.json({ ok: true });
  }));
  api.put('/days/:date', express.json({ limit: '200kb' }), wrap(async (req, res) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.date)) return res.status(400).json({ error: 'bad date' });
    if (!req.body || typeof req.body !== 'object') return res.status(400).json({ error: 'bad body' });
    await store.putDay(req.params.date, JSON.stringify(req.body)); res.json({ ok: true });
  }));
  api.delete('/days/:date', wrap(async (req, res) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.date)) return res.status(400).json({ error: 'bad date' });
    await store.delDay(req.params.date); res.json({ ok: true });
  }));
  api.post('/upload', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '4mb' }), wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'no image' });
    const mime = req.headers['content-type'].split(';')[0];
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
    const name = crypto.randomUUID() + '.' + ext;
    await store.putImage(name, req.body, mime);
    res.json({ url: '/uploads/' + name });
  }));
  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));

  app.get('/uploads/:name', requireAuth, wrap(async (req, res) => {
    if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(req.params.name)) return res.sendStatus(404);
    const img = await store.getImage(req.params.name);
    if (!img) return res.sendStatus(404);
    res.set({ 'Content-Type': img.mime, 'Cache-Control': 'private, max-age=31536000, immutable' });
    res.send(img.buf);
  }));

  if (serveStatic) {
    app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], maxAge: '1h' }));
  }
  app.get('/healthz', (req, res) => res.send('ok'));
  return app;
}
module.exports = { createApp };
