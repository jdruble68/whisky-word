import { Router } from 'express';
import { pool, DEFAULT_ADMIN_NAME } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

const VALID_CATEGORIES = ['Whiskey', 'Bourbon', 'Rye', 'Scotch', 'Cocktail', 'Other'];

async function isUserAdmin(userId) {
  const { rows } = await pool.query('SELECT name, is_admin FROM users WHERE id = $1', [userId]);
  if (rows.length === 0) return false;
  if (rows[0].is_admin) return true;
  return Boolean(
    DEFAULT_ADMIN_NAME &&
      rows[0].name.trim().toLowerCase() === DEFAULT_ADMIN_NAME.toLowerCase()
  );
}

// GET /api/pours?category=All&q=
router.get('/', async (req, res) => {
  const category = String(req.query.category || '').trim();
  const q = String(req.query.q || '').trim();
  const params = [];
  const conditions = [];

  if (category && category !== 'All') {
    params.push(category);
    conditions.push(`p.category = $${params.length}`);
  }
  if (q) {
    params.push(`%${q}%`);
    conditions.push(
      `(p.name ILIKE $${params.length} OR COALESCE(p.distillery,'') ILIKE $${params.length} OR COALESCE(p.notes,'') ILIKE $${params.length})`
    );
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const poursRes = await pool.query(
      `SELECT p.id, p.name, p.category, p.distillery, p.notes, p.added_by,
              COALESCE(u.name, 'Member') AS added_by_name, p.created_at
       FROM pours p
       LEFT JOIN users u ON u.id = p.added_by
       ${where}
       ORDER BY p.created_at DESC
       LIMIT 100`,
      params
    );

    const ratingsRes = await pool.query(
      `SELECT r.pour_id, r.user_id, u.name AS user_name, r.rating, r.comment, r.updated_at
       FROM pour_ratings r
       JOIN users u ON u.id = r.user_id
       ORDER BY r.updated_at DESC`
    );

    const ratingsByPour = new Map();
    for (const r of ratingsRes.rows) {
      if (!ratingsByPour.has(r.pour_id)) ratingsByPour.set(r.pour_id, []);
      ratingsByPour.get(r.pour_id).push(r);
    }

    const pours = poursRes.rows.map((p) => {
      const list = ratingsByPour.get(p.id) || [];
      const count = list.length;
      const avg = count > 0 ? list.reduce((sum, r) => sum + r.rating, 0) / count : null;
      const mine = list.find((r) => r.user_id === req.userId) || null;
      return {
        ...p,
        avg_rating: avg !== null ? Number(avg.toFixed(1)) : null,
        rating_count: count,
        my_rating: mine ? mine.rating : 0,
        my_comment: mine ? mine.comment || '' : '',
        ratings: list
      };
    });

    res.json({ pours });
  } catch {
    res.status(500).json({ error: 'Failed to load pours' });
  }
});

// POST /api/pours — add a whiskey or mixed drink (plus optional initial rating)
router.post('/', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const rawCategory = String(req.body?.category || 'Whiskey').trim();
  const category = VALID_CATEGORIES.includes(rawCategory) ? rawCategory : 'Whiskey';
  const distillery = String(req.body?.distillery || '').trim() || null;
  const notes = String(req.body?.notes || '').trim() || null;
  const initialRating = Number(req.body?.rating || 0);

  if (!name || name.length > 100) {
    return res.status(400).json({ error: 'Please enter a drink name.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO pours (name, category, distillery, notes, added_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, category, distillery, notes, added_by, created_at`,
      [name, category, distillery, notes, req.userId]
    );
    const pour = rows[0];

    if (initialRating >= 1 && initialRating <= 5) {
      await client.query(
        `INSERT INTO pour_ratings (pour_id, user_id, rating, comment)
         VALUES ($1, $2, $3, $4)`,
        [pour.id, req.userId, initialRating, null]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ pour: { ...pour, added_by_name: req.userName } });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Failed to add pour' });
  } finally {
    client.release();
  }
});

// PUT /api/pours/:id/rate — upsert current user's 1–5 rating and optional comment
router.put('/:id/rate', async (req, res) => {
  const pourId = Number(req.params.id);
  const rating = Number(req.body?.rating);
  const comment = String(req.body?.comment || '').trim().slice(0, 400) || null;

  if (!Number.isInteger(pourId) || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5 stars.' });
  }

  try {
    await pool.query(
      `INSERT INTO pour_ratings (pour_id, user_id, rating, comment, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (pour_id, user_id)
       DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, updated_at = NOW()`,
      [pourId, req.userId, rating, comment]
    );
    res.json({ saved: true });
  } catch {
    res.status(500).json({ error: 'Failed to save rating' });
  }
});

// PATCH /api/pours/:id — owner or admin can edit a pour (keeps all ratings intact!)
router.patch('/:id', async (req, res) => {
  const pourId = Number(req.params.id);
  const name = String(req.body?.name || '').trim();
  const rawCategory = String(req.body?.category || 'Whiskey').trim();
  const category = VALID_CATEGORIES.includes(rawCategory) ? rawCategory : 'Whiskey';
  const distillery = String(req.body?.distillery || '').trim() || null;
  const notes = String(req.body?.notes || '').trim() || null;

  if (!name || name.length > 100) {
    return res.status(400).json({ error: 'Please enter a drink name.' });
  }

  try {
    const existing = await pool.query('SELECT added_by FROM pours WHERE id = $1', [pourId]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Pour not found' });
    const admin = await isUserAdmin(req.userId);
    if (existing.rows[0].added_by !== req.userId && !admin) {
      return res.status(403).json({ error: 'Only the creator or admin can edit this pour.' });
    }
    const { rows } = await pool.query(
      `UPDATE pours
       SET name = $1, category = $2, distillery = $3, notes = $4
       WHERE id = $5
       RETURNING id, name, category, distillery, notes, added_by, created_at`,
      [name, category, distillery, notes, pourId]
    );
    res.json({ pour: rows[0] });
  } catch {
    res.status(500).json({ error: 'Failed to update pour' });
  }
});

// DELETE /api/pours/:id — owner or admin can remove a pour
router.delete('/:id', async (req, res) => {
  const pourId = Number(req.params.id);
  try {
    const existing = await pool.query('SELECT added_by FROM pours WHERE id = $1', [pourId]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Pour not found' });
    const admin = await isUserAdmin(req.userId);
    if (existing.rows[0].added_by !== req.userId && !admin) {
      return res.status(403).json({ error: 'Only the creator or admin can delete this pour.' });
    }
    await pool.query('DELETE FROM pours WHERE id = $1', [pourId]);
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete pour' });
  }
});

export default router;
