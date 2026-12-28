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
