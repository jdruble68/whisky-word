# Whiskey & the Word

A warm, minimalist dark-mode Progressive Web App (PWA) for daily notes, shared group prayers, 7-day Scripture memorization, and Web Push reminders — built for single-service deployment on **Railway** with PostgreSQL.

## Stack

- **Backend**: Node.js + Express (`server/index.js`) serving both the REST API and the built Vite frontend on `process.env.PORT || 3000`.
- **Database**: PostgreSQL (`pg`) using `DATABASE_URL` with automatic schema initialization on server startup (`server/db.js`).
- **Frontend**: React 19 + Vite + Tailwind CSS v4, plus `manifest.json` and `public/sw.js` for iPhone/Android home-screen install and Web Push.
- **Notifications**: `web-push` with VAPID keys + a protected `POST /api/cron/send-reminders` endpoint for Railway Cron.

## Local Development

```bash
npm install
cp .env.example .env
# Fill in DATABASE_URL (local Postgres or Railway public URL)
npm run generate-vapid   # paste keys into .env
npm run dev:server       # Express API on http://localhost:3000
npm run dev              # Vite dev server on http://localhost:5173 (proxies /api)
```

## Deploying to Railway

1. **Push this folder to a GitHub repo.**
2. **Create a new Railway project** and add a **PostgreSQL** database service.
3. **Add a Web Service** connected to your GitHub repo. Railway automatically detects Node.js and runs:
   - Build Command: `npm run build`
   - Start Command: `npm start`
4. **Set Environment Variables** on the Web Service:
   - `DATABASE_URL`: reference your Postgres service (`${{Postgres.DATABASE_URL}}`)
   - `VAPID_PUBLIC_KEY`: generated via `npm run generate-vapid`
   - `VAPID_PRIVATE_KEY`: generated via `npm run generate-vapid`
   - `VAPID_SUBJECT`: `mailto:your-email@example.com`
   - `CRON_SECRET`: a long random string (used to protect `/api/cron/send-reminders`)
   - `SESSION_SECRET`: *(optional)* separate secret for signing auth tokens
5. On first startup, `server/db.js` automatically creates the `users`, `notes`, `verses`, and `memorization_progress` tables and seeds an initial Verse of the Week (`Proverbs 27:17`).

## Enabling Scheduled Reminders (Railway Cron)

Add a **Cron Job** service (or any scheduler like cron-job.org) that pings your app every **10 minutes** (`*/10 * * * *`):

```bash
curl -X POST "https://YOUR-RAILWAY-DOMAIN.up.railway.app/api/cron/send-reminders" \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

When triggered, the endpoint:
- Checks each subscribed user's local time (using their saved timezone, default `America/New_York`).
- Matches their Morning, Midday, or Evening reminder times (±8 minutes window).
- Only sends the reminders active for their current Day (1–7):
  - **Days 1–2**: Morning, Midday, Evening (3x)
  - **Days 3–4**: Morning, Evening (2x)
  - **Days 5–7**: Morning (1x)
- Sends a Web Push notification (e.g., *"Day 3 check-in for Proverbs 27:17 — tap to test yourself."*).

> **Tip:** To switch to SMS texts later, you can add Twilio directly inside `server/routes/cron.js` without changing any of the scheduling logic.

## Installing on iPhone / Android

- **iPhone (Safari)**: Open your Railway HTTPS URL → **Share** → **Add to Home Screen**. (iOS requires Home Screen install before Web Push notifications can be enabled.)
- **Android (Chrome)**: Open your Railway HTTPS URL → tap **Install App**.
