import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

// GET /api/progress?verseId=123
router.get('/', async (req, res) => {
  const verseId = Number(req.query.verseId);
  if (!verseId) {
    return res.status(400).json({ error: 'verseId is required' });
  }

  try {
    const { rows } = await pool.query(
      `SELECT day_number, completed_count, updated_at
       FROM memorization_progress
       WHERE user_id = $1 AND verse_id = $2
       ORDER BY day_number ASC`,
      [req.userId, verseId]
    );
    res.json({ progress: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load progress' });
  }
});

// PUT /api/progress — upsert day_number (1–7) completed_count
router.put('/', async (req, res) => {
  const verseId = Number(req.body?.verse_id);
  const dayNumber = Number(req.body?.day_number);
  const completedCount = Math.max(0, Math.min(3, Number(req.body?.completed_count ?? 0)));

  if (!verseId || dayNumber < 1 || dayNumber > 7) {
    return res.status(400).json({ error: 'Valid verse_id and day_number (1-7) are required.' });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO memorization_progress (user_id, verse_id, day_number, completed_count, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (user_id, verse_id, day_number)
       DO UPDATE SET completed_count = EXCLUDED.completed_count, updated_at = NOW()
       RETURNING day_number, completed_count, updated_at`,
      [req.userId, verseId, dayNumber, completedCount]
    );
    res.json({ entry: rows[0] });
  } catch {
    res.status(500).json({ error: 'Failed to update progress' });
  }
});

// DELETE /api/progress/:verseId — reset week for current user
router.delete('/:verseId', async (req, res) => {
  const verseId = Number(req.params.verseId);
  try {
    await pool.query(
      'DELETE FROM memorization_progress WHERE user_id = $1 AND verse_id = $2',
      [req.userId, verseId]
    );
    res.json({ reset: true });
  } catch {
    res.status(500).json({ error: 'Failed to reset progress' });
  }
});

export default router;
