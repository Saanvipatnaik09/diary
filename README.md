# 2027, the life I'm creating (diary app)

A private 365-page diary. Express, one password (optional), and storage that adapts:
- on your computer: a SQLite file in `data/` (no setup)
- on Vercel: a free Upstash Redis database

## Run it on your Mac
    npm install
    npm start
Open http://localhost:3000. No password by default. Add one with `DIARY_PASSWORD="something-long" npm start`.
Needs Node 22.13 or newer (`node -v`). Your entries and photos are in the `data/` folder: back it up.


## Put it online for free (Cloudflare Workers)
1. Push this folder to a private GitHub repo.
2. dash.cloudflare.com > Compute > Workers & Pages > Create application > import the repo. Leave build command empty, deploy command `npx wrangler deploy`.
3. The first deploy creates the free D1 database by itself (the `DB` binding in `wrangler.jsonc`).
4. Worker > Settings > Variables and Secrets: add two **Secrets**, `DIARY_PASSWORD` (8+ characters) and `SESSION_SECRET` (about 40 random characters).
5. Open the `*.workers.dev` link and log in.
If step 3 complains about the database: create one under Storage & databases > D1, then in `wrangler.jsonc` write
`"d1_databases": [{ "binding": "DB", "database_name": "diary", "database_id": "PASTE_ID" }]`, commit and push.

## Or Vercel (needs a free Upstash Redis)
Do this once. Takes about 10 minutes.

1. Make a free account at vercel.com (Hobby plan, no card).
2. In this folder, in Terminal:  `npx vercel`
   Log in when it asks, accept the defaults (project name: your choice, "Link to existing project": no). It gives you a preview link.
3. In the Vercel dashboard, open the project, go to **Storage**, add **Upstash Redis** (free plan), and connect it to the project. This adds the database settings (`KV_REST_API_URL`, `KV_REST_API_TOKEN`) for you.
4. Project **Settings > Environment Variables**, add two:
   - `DIARY_PASSWORD`: a password of at least 8 characters
   - `SESSION_SECRET`: any long random text (mash the keyboard for 40 characters)
5. Back in Terminal:  `npx vercel --prod`
   That is your live diary. Open the link on your phone and laptop, log in, write.

Updating later: change files, run `npx vercel --prod` again. Entries are in Redis, so they stay.

**Keep the password.** Without it, anyone with the link can read and edit your diary.

## Backups
Entries and ticks: the ⋯ menu > Download backup. On Vercel, photos live in Upstash, so also keep your originals.
On your Mac, copy the `data/` folder.

## How it is built
- `lib/app.js`: login (signed cookie, 90 days), `/api/state`, `/api/meta`, `/api/days/:date`, `/api/upload`, photos served only when logged in.
- `lib/sqlite-store.js` and `lib/redis-store.js`: the two places data can live.
- `server.js`: runs it on your computer. `api/index.js` + `vercel.json`: runs it on Vercel.
- `public/index.html`: the diary. Opened as a plain file it still works and saves in the browser only.
