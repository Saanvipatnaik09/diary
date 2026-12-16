'use strict';
/* Run the diary on your own computer or a server: npm start */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createApp } = require('./lib/app');
const pickStore = require('./lib/pick-store');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PASSWORD = process.env.DIARY_PASSWORD;
fs.mkdirSync(DATA_DIR, { recursive: true });
const secretFile = path.join(DATA_DIR, '.secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = process.env.SESSION_SECRET || fs.readFileSync(secretFile, 'utf8');
if (!PASSWORD) console.log('No DIARY_PASSWORD set: the diary is open to anyone who can reach this address. Fine on your own computer, not for a public website.');

const { store, kind } = pickStore(DATA_DIR);
const app = createApp(store, { password: PASSWORD, secret: SECRET, serveStatic: true });
app.listen(PORT, () => console.log(`Diary running on http://localhost:${PORT}  (${kind === 'sqlite' ? 'data in ' + DATA_DIR : 'data in Upstash Redis'})`));
