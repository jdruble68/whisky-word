import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';
import { resolveGroupContext } from '../groupContext.js';

const router = Router();
router.use(requireAuth, resolveGroupContext);

// GET /api/notes?scope=mine|group&q=search
router.get('/', async (req, res) => {
  const scope = req.query.scope === 'group' ? 'group' : 'mine';
  const query = String(req.query.q || '').trim();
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
  }

  if (query) {
    params.push(`%${query}%`);
    conditions.push(`(n.content ILIKE $${params.length} OR u.name ILIKE $${params.length})`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const { rows } = await pool.query(
      `SELECT n.id, n.user_id, u.name AS author_name, n.content, n.is_pinned, n.is_shared, n.created_at
       FROM notes n
       JOIN users u ON u.id = n.user_id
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
    const { rows } = await pool.query(
      `INSERT INTO notes (user_id, content, is_shared, group_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, user_id, content, is_pinned, is_shared, group_id, created_at`,
      [req.userId, content, isShared, isShared ? req.groupId : null]
    );
    res.status(201).json({
      note: { ...rows[0], author_name: req.userName }
    });
  } catch {
    res.status(500).json({ error: 'Failed to save note' });
  }
});

// PATCH /api/notes/:id (toggle pin / share / edit content — owner only)
router.patch('/:id', async (req, res) => {
  const noteId = Number(req.params.id);
  const { is_pinned, is_shared, content } = req.body || {};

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

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update.' });
    }

    params.push(noteId);
    const { rows } = await pool.query(
      `UPDATE notes SET ${updates.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, user_id, content, is_pinned, is_shared, created_at`,
      params
    );
    res.json({ note: { ...rows[0], author_name: req.userName } });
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
