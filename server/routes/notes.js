import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';
import { resolveGroupContext } from '../groupContext.js';

const router = Router();
router.use(requireAuth, resolveGroupContext);

// GET /api/notes/categories — list current user's personal note categories
router.get('/categories', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.name, COUNT(n.id)::int AS note_count
       FROM note_categories c
       LEFT JOIN notes n ON n.category_id = c.id AND n.user_id = $1
       WHERE c.user_id = $1
       GROUP BY c.id, c.name
       ORDER BY c.name ASC`,
      [req.userId]
    );
    res.json({ categories: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load categories' });
  }
});

// POST /api/notes/categories — create a new personal note category
router.post('/categories', async (req, res) => {
  const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 40) {
    return res.status(400).json({ error: 'Category name must be 1–40 characters.' });
  }

  try {
    const dup = await pool.query(
      'SELECT id FROM note_categories WHERE user_id = $1 AND LOWER(name) = LOWER($2)',
      [req.userId, name]
    );
    if (dup.rows.length > 0) {
      return res.status(409).json({ error: 'You already have a category with that name.' });
    }
    const { rows } = await pool.query(
      'INSERT INTO note_categories (user_id, name) VALUES ($1, $2) RETURNING id, name',
      [req.userId, name]
    );
    res.status(201).json({ category: { ...rows[0], note_count: 0 } });
  } catch {
    res.status(500).json({ error: 'Failed to create category' });
  }
});

// DELETE /api/notes/categories/:id — delete a personal category (keeps notes, clears tag)
router.delete('/categories/:id', async (req, res) => {
  const categoryId = Number(req.params.id);
  try {
    const { rowCount } = await pool.query(
      'DELETE FROM note_categories WHERE id = $1 AND user_id = $2',
      [categoryId, req.userId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Category not found' });
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete category' });
  }
});

// GET /api/notes?scope=mine|group&q=search&categoryId=
router.get('/', async (req, res) => {
  const scope = req.query.scope === 'group' ? 'group' : 'mine';
  const query = String(req.query.q || '').trim();
  const rawCategoryId = String(req.query.categoryId || '').trim();
  const params = [];
  const conditions = [];

  if (scope === 'group') {
    if (!req.groupId) {
      return res.json({ notes: [] });
    }
    params.push(req.groupId);
    conditions.push(`n.is_shared = TRUE AND n.group_id = $${params.length}`);
  } else {
    params.push(req.userId);
    conditions.push(`n.user_id = $${params.length}`);
    if (rawCategoryId === 'uncategorized') {
      conditions.push('n.category_id IS NULL');
    } else if (rawCategoryId && Number.isInteger(Number(rawCategoryId))) {
      params.push(Number(rawCategoryId));
      conditions.push(`n.category_id = $${params.length}`);
    }
  }

  if (query) {
    params.push(`%${query}%`);
    conditions.push(`(n.content ILIKE $${params.length} OR u.name ILIKE $${params.length})`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const { rows } = await pool.query(
      `SELECT n.id, n.user_id, u.name AS author_name, n.content, n.is_pinned, n.is_shared,
              n.category_id, nc.name AS category_name, n.created_at
       FROM notes n
       JOIN users u ON u.id = n.user_id
       LEFT JOIN note_categories nc ON nc.id = n.category_id
       ${where}
       ORDER BY n.created_at ASC
       LIMIT 300`,
      params
    );
    res.json({ notes: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load notes' });
  }
});

// POST /api/notes
router.post('/', async (req, res) => {
  const content = String(req.body?.content || '').trim();
  const isShared = Boolean(req.body?.is_shared);
  const rawCatId = req.body?.category_id;
  const categoryId = rawCatId ? Number(rawCatId) : null;

  if (!content) {
    return res.status(400).json({ error: 'Note content cannot be empty.' });
  }
  if (content.length > 3000) {
    return res.status(400).json({ error: 'Note is too long (max 3000 characters).' });
  }
  if (isShared && !req.groupId) {
    return res.status(403).json({ error: 'Join or create a group first to share notes.' });
  }

  try {
    let categoryName = null;
    if (categoryId && Number.isInteger(categoryId)) {
      const catRes = await pool.query(
        'SELECT name FROM note_categories WHERE id = $1 AND user_id = $2',
        [categoryId, req.userId]
      );
      if (catRes.rows.length === 0) {
        return res.status(400).json({ error: 'Invalid category.' });
      }
      categoryName = catRes.rows[0].name;
    }

    const { rows } = await pool.query(
      `INSERT INTO notes (user_id, content, is_shared, group_id, category_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, user_id, content, is_pinned, is_shared, group_id, category_id, created_at`,
      [req.userId, content, isShared, isShared ? req.groupId : null, categoryName ? categoryId : null]
    );
    res.status(201).json({
      note: { ...rows[0], author_name: req.userName, category_name: categoryName }
    });
  } catch {
    res.status(500).json({ error: 'Failed to save note' });
  }
});

// PATCH /api/notes/:id (toggle pin / share / edit content / change category — owner only)
router.patch('/:id', async (req, res) => {
  const noteId = Number(req.params.id);
  const { is_pinned, is_shared, content, category_id } = req.body || {};

  try {
    const existing = await pool.query('SELECT user_id FROM notes WHERE id = $1', [noteId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Note not found' });
    }
    if (existing.rows[0].user_id !== req.userId) {
      return res.status(403).json({ error: 'You can only update your own notes.' });
    }

    const updates = [];
    const params = [];

    if (typeof is_pinned === 'boolean') {
      params.push(is_pinned);
      updates.push(`is_pinned = $${params.length}`);
    }
    if (typeof is_shared === 'boolean') {
      if (is_shared && !req.groupId) {
        return res.status(403).json({ error: 'Join or create a group first to share notes.' });
      }
      params.push(is_shared);
      updates.push(`is_shared = $${params.length}`);
      params.push(is_shared ? req.groupId : null);
      updates.push(`group_id = $${params.length}`);
    }
    if (typeof content === 'string' && content.trim()) {
      params.push(content.trim());
      updates.push(`content = $${params.length}`);
    }
    if (category_id !== undefined) {
      if (category_id === null || category_id === '') {
        params.push(null);
        updates.push(`category_id = $${params.length}`);
      } else {
        const cid = Number(category_id);
        const catRes = await pool.query(
          'SELECT id FROM note_categories WHERE id = $1 AND user_id = $2',
          [cid, req.userId]
        );
        if (catRes.rows.length === 0) {
          return res.status(400).json({ error: 'Invalid category.' });
        }
        params.push(cid);
        updates.push(`category_id = $${params.length}`);
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update.' });
    }

    params.push(noteId);
    const { rows } = await pool.query(
      `UPDATE notes SET ${updates.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, user_id, content, is_pinned, is_shared, category_id, created_at`,
      params
    );
    const updated = rows[0];
    let categoryName = null;
    if (updated.category_id) {
      const catRes = await pool.query('SELECT name FROM note_categories WHERE id = $1', [
        updated.category_id
      ]);
      categoryName = catRes.rows[0]?.name || null;
    }
    res.json({ note: { ...updated, author_name: req.userName, category_name: categoryName } });
  } catch {
    res.status(500).json({ error: 'Failed to update note' });
  }
});

// DELETE /api/notes/:id (owner only)
router.delete('/:id', async (req, res) => {
  const noteId = Number(req.params.id);
  try {
    const { rowCount } = await pool.query(
      'DELETE FROM notes WHERE id = $1 AND user_id = $2',
      [noteId, req.userId]
    );
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Note not found or not authorized.' });
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete note' });
  }
});

export default router;
