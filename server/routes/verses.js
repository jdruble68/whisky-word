import { Router } from 'express';
import { pool, DEFAULT_ADMIN_NAME } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();

async function isUserAdmin(userId) {
  const { rows } = await pool.query('SELECT name, is_admin FROM users WHERE id = $1', [userId]);
  if (rows.length === 0) return false;
  if (rows[0].is_admin) return true;
  if (
    DEFAULT_ADMIN_NAME &&
    rows[0].name.trim().toLowerCase() === DEFAULT_ADMIN_NAME.toLowerCase()
  ) {
    await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [userId]);
    return true;
  }
  return false;
}

// GET /api/verses/active — returns active Group verse and the user's Personal verse (if set)
router.get('/active', requireAuth, async (req, res) => {
  try {
    const [groupRes, personalRes] = await Promise.all([
      pool.query(
        `SELECT id, reference, text, translation, week_start_date, owner_user_id, is_active
         FROM verses
         WHERE owner_user_id IS NULL AND is_active = TRUE
         ORDER BY id DESC
         LIMIT 1`
      ),
      pool.query(
        `SELECT id, reference, text, translation, week_start_date, owner_user_id, is_active
         FROM verses
         WHERE owner_user_id = $1 AND is_active = TRUE
         ORDER BY id DESC
         LIMIT 1`,
        [req.userId]
      )
    ]);

    const groupVerse = groupRes.rows[0] || null;
    const personalVerse = personalRes.rows[0] || null;

    res.json({
      verse: groupVerse || personalVerse,
      groupVerse,
      personalVerse
    });
  } catch {
    res.status(500).json({ error: 'Failed to load active verse' });
  }
});

// GET /api/verses/history — group verse history
router.get('/history', requireAuth, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, reference, text, translation, week_start_date, owner_user_id, is_active
       FROM verses
       WHERE owner_user_id IS NULL
       ORDER BY is_active DESC, id DESC
       LIMIT 25`
    );
    res.json({ verses: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load verse history' });
  }
});

// POST /api/verses — set Group verse (admin only) or Personal verse (any member)
router.post('/', requireAuth, async (req, res) => {
  const reference = String(req.body?.reference || '').trim();
  const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim();
  const translation = String(req.body?.translation || 'WEB').trim().toUpperCase();
  const scope = req.body?.scope === 'personal' ? 'personal' : 'group';

  if (!reference || !text) {
    return res.status(400).json({ error: 'Reference and text are required.' });
  }

  if (scope === 'group') {
    const admin = await isUserAdmin(req.userId);
    if (!admin) {
      return res.status(403).json({
        error: 'Only the group admin can assign the Group Verse. Switch to "My Verse" to set your own.'
      });
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (scope === 'personal') {
      await client.query(
        'UPDATE verses SET is_active = FALSE WHERE owner_user_id = $1 AND is_active = TRUE',
        [req.userId]
      );
      const { rows } = await client.query(
        `INSERT INTO verses (reference, text, translation, week_start_date, owner_user_id, is_active)
         VALUES ($1, $2, $3, CURRENT_DATE, $4, TRUE)
         RETURNING id, reference, text, translation, week_start_date, owner_user_id, is_active`,
        [reference, text, translation, req.userId]
      );
      await client.query('COMMIT');
      return res.status(201).json({ verse: rows[0], scope: 'personal' });
    }

    // Group scope (admin only)
    await client.query(
      'UPDATE verses SET is_active = FALSE WHERE owner_user_id IS NULL AND is_active = TRUE'
    );
    const { rows } = await client.query(
      `INSERT INTO verses (reference, text, translation, week_start_date, owner_user_id, is_active)
       VALUES ($1, $2, $3, CURRENT_DATE, NULL, TRUE)
       RETURNING id, reference, text, translation, week_start_date, owner_user_id, is_active`,
      [reference, text, translation]
    );
    await client.query('COMMIT');
    res.status(201).json({ verse: rows[0], scope: 'group' });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Failed to save verse' });
  } finally {
    client.release();
  }
});

// DELETE /api/verses/personal — clear the current user's personal verse
router.delete('/personal', requireAuth, async (req, res) => {
  try {
    await pool.query(
      'UPDATE verses SET is_active = FALSE WHERE owner_user_id = $1 AND is_active = TRUE',
      [req.userId]
    );
    res.json({ cleared: true });
  } catch {
    res.status(500).json({ error: 'Failed to clear personal verse' });
  }
});

export default router;
