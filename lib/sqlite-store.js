'use strict';
/* Storage on your own computer or server: one SQLite file plus an uploads folder. */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

module.exports = function sqliteStore(dataDir) {
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'diary.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL);
  `);
  const q = {
    getMeta: db.prepare('SELECT json FROM meta WHERE id = 1'),
    putMeta: db.prepare("INSERT INTO meta (id, json, updated_at) VALUES (1, ?, datetime('now')) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at"),
    allDays: db.prepare('SELECT date, json FROM days ORDER BY date'),
    putDay: db.prepare("INSERT INTO days (date, json, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(date) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at"),
    delDay: db.prepare('DELETE FROM days WHERE date = ?')
  };
  const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  return {
    async getState() {
      const m = q.getMeta.get(); const days = {};
      for (const r of q.allDays.all()) days[r.date] = JSON.parse(r.json);
      return { meta: m ? JSON.parse(m.json) : null, days };
    },
    async putMeta(json) { q.putMeta.run(json); },
    async putDay(date, json) { q.putDay.run(date, json); },
    async delDay(date) { q.delDay.run(date); },
    async putImage(name, buf) { fs.writeFileSync(path.join(dataDir, 'uploads', name), buf); },
    async getImage(name) {
      try { return { buf: fs.readFileSync(path.join(dataDir, 'uploads', name)), mime: MIME[name.split('.').pop()] }; } catch (e) { return null; }
    }
  };
};
