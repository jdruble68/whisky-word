import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();

// GET /api/verses/active
router.get('/active', requireAuth, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, reference, text, translation, week_start_date, is_active
       FROM verses
       WHERE is_active = TRUE
       ORDER BY id DESC
       LIMIT 1`
    );
    res.json({ verse: rows[0] || null });
  } catch {
    res.status(500).json({ error: 'Failed to load active verse' });
  }
});

// GET /api/verses/history
router.get('/history', requireAuth, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, reference, text, translation, week_start_date, is_active
       FROM verses
       ORDER BY is_active DESC, id DESC
       LIMIT 25`
    );
    res.json({ verses: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load verse history' });
  }
});

// POST /api/verses — set a new active Verse of the Week for the group
router.post('/', requireAuth, async (req, res) => {
  const reference = String(req.body?.reference || '').trim();
  const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim();
  const translation = String(req.body?.translation || 'WEB').trim().toUpperCase();

  if (!reference || !text) {
    return res.status(400).json({ error: 'Reference and text are required.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE verses SET is_active = FALSE WHERE is_active = TRUE');
    const { rows } = await client.query(
      `INSERT INTO verses (reference, text, translation, week_start_date, is_active)
       VALUES ($1, $2, $3, CURRENT_DATE, TRUE)
       RETURNING id, reference, text, translation, week_start_date, is_active`,
      [reference, text, translation]
    );
    await client.query('COMMIT');
    res.status(201).json({ verse: rows[0] });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Failed to save Verse of the Week' });
  } finally {
    client.release();
  }
});

export default router;
