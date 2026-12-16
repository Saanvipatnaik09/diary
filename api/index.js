'use strict';
/* Vercel entry: all /api/* and /uploads/* requests land here (see vercel.json). The pages themselves are served from public/. */
const { createApp } = require('../lib/app');
const pickStore = require('../lib/pick-store');

const { store } = pickStore();
module.exports = createApp(store, { password: process.env.DIARY_PASSWORD, secret: process.env.SESSION_SECRET, serveStatic: false });
