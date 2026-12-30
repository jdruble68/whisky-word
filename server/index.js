import 'dotenv/config';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';

import { initDatabase } from './db.js';
import authRoutes from './routes/auth.js';
import notesRoutes from './routes/notes.js';
import versesRoutes from './routes/verses.js';
import progressRoutes from './routes/progress.js';
import remindersRoutes from './routes/reminders.js';
import cronRoutes from './routes/cron.js';
import adminRoutes from './routes/admin.js';
import poursRoutes from './routes/pours.js';
import groupsRoutes from './routes/groups.js';
import reportsRoutes from './routes/reports.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../dist');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Health check for Railway
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'whiskey-and-the-word' });
});

// REST API routes
app.use('/api', authRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/verses', versesRoutes);
app.use('/api/progress', progressRoutes);
app.use('/api/reminders', remindersRoutes);
app.use('/api/cron', cronRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/pours', poursRoutes);
app.use('/api/groups', groupsRoutes);
app.use('/api/reports', reportsRoutes);

// Public Privacy Policy & Account Deletion pages (required for Google Play Store)
app.get('/privacy', (_req, res) => {
  res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Privacy Policy — Whiskey &amp; the Word</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #121110; color: #F2ECE4; max-width: 680px; margin: 0 auto; padding: 32px 20px; line-height: 1.65; }
    h1, h2 { color: #E8B86D; }
    a { color: #E8B86D; }
    .card { background: #1F1B18; border: 1px solid rgba(255,255,255,0.12); border-radius: 14px; padding: 20px; margin-top: 20px; }
  </style>
</head>
<body>
  <h1>Privacy Policy</h1>
  <p>Last updated: December 30, 2026</p>
  <div class="card">
    <h2>1. Information We Collect</h2>
    <p>When you create an account, we store your display name, email address (if provided), a hashed 4-digit PIN, your personal and shared notes, Scripture memorization progress, group memberships, pour ratings, and optional Web Push notification subscriptions.</p>
    <h2>2. How We Use Your Data</h2>
    <p>Your data is used solely to provide your personal journaling, Scripture memory reminders, and private group fellowship features. We do not sell, rent, or share your personal data with third parties or advertisers.</p>
    <h2>3. Data Retention &amp; Deletion</h2>
    <p>You can permanently delete your account and all associated personal data anytime inside the app under <strong>Settings &rarr; Account Info &rarr; Delete Account</strong>, or see <a href="/delete-account">/delete-account</a>.</p>
    <h2>4. Contact</h2>
    <p>Questions or moderation requests can be sent to your group administrator or app maintainer.</p>
  </div>
</body>
</html>`);
});

app.get('/delete-account', (_req, res) => {
  res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Delete Account — Whiskey &amp; the Word</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #121110; color: #F2ECE4; max-width: 680px; margin: 0 auto; padding: 32px 20px; line-height: 1.65; }
    h1, h2 { color: #E8B86D; }
    a { color: #E8B86D; }
    .card { background: #1F1B18; border: 1px solid rgba(255,255,255,0.12); border-radius: 14px; padding: 20px; margin-top: 20px; }
  </style>
</head>
<body>
  <h1>Account &amp; Data Deletion</h1>
  <div class="card">
    <h2>How to Delete Your Account</h2>
    <ol>
      <li>Open the app and sign in to your account.</li>
      <li>Tap the <strong>Settings</strong> tab in the bottom navigation bar.</li>
      <li>Scroll to <strong>Account Info</strong> and tap <strong>Delete Account</strong>.</li>
      <li>Confirm deletion to permanently remove your profile, personal notes, note categories, memorization progress, push subscription, and group memberships.</li>
    </ol>
    <p><a href="/">&larr; Return to App</a></p>
  </div>
</body>
</html>`);
});

// Serve built React/Vite frontend static files
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.send('Whiskey & the Word API is running. Run "npm run build" to build the frontend.');
  });
}

// Start server after initializing PostgreSQL schema
initDatabase()
  .catch((err) => {
    console.error('Database initialization error:', err.message);
  })
  .finally(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Whiskey & the Word listening on port ${PORT}`);
    });
  });
