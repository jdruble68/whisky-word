import { Router } from 'express';
import { pool, DEFAULT_ADMIN_NAME } from '../db.js';
import { requireAuth, hashPin } from '../auth.js';

const router = Router();
router.use(requireAuth);

async function requireAdmin(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT name, is_admin FROM users WHERE id = $1', [req.userId]);
    if (rows.length === 0) return res.status(401).json({ error: 'Account not found' });
    const matchesConfigured =
      DEFAULT_ADMIN_NAME &&
      rows[0].name.trim().toLowerCase() === DEFAULT_ADMIN_NAME.toLowerCase();
    if (!rows[0].is_admin && !matchesConfigured) {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    next();
  } catch {
    res.status(500).json({ error: 'Authorization check failed' });
  }
}

router.use(requireAdmin);

// GET /api/admin/users — list all user accounts for admin overview
router.get('/users', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, is_admin, reminder_times,
              (push_subscription IS NOT NULL) AS has_push,
              pin_attempts,
              (pin_locked_until IS NOT NULL AND pin_locked_until > NOW()) AS is_locked,
              created_at
       FROM users
       ORDER BY is_admin DESC, created_at ASC`
    );
    res.json({ users: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load member accounts' });
  }
});

// POST /api/admin/users/:id/reset-pin — reset a member's 4-digit PIN & unlock
router.post('/users/:id/reset-pin', async (req, res) => {
  const targetId = Number(req.params.id);
  const newPin = String(req.body?.pin || '').trim();
  if (!Number.isInteger(targetId) || !/^\d{4}$/.test(newPin)) {
    return res.status(400).json({ error: 'Enter a valid 4-digit PIN.' });
  }
  try {
    const pinHash = hashPin(newPin);
    const { rowCount } = await pool.query(
      `UPDATE users
       SET pin = $1, pin_attempts = 0, pin_locked_until = NULL
       WHERE id = $2`,
      [pinHash, targetId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Member not found' });
    res.json({ reset: true });
  } catch {
    res.status(500).json({ error: 'Failed to reset PIN' });
  }
});

// POST /api/admin/users/:id/unlock — clear a PIN lockout immediately
router.post('/users/:id/unlock', async (req, res) => {
  const targetId = Number(req.params.id);
  try {
    const { rowCount } = await pool.query(
      'UPDATE users SET pin_attempts = 0, pin_locked_until = NULL WHERE id = $1',
      [targetId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Member not found' });
    res.json({ unlocked: true });
  } catch {
    res.status(500).json({ error: 'Failed to unlock account' });
  }
});

// PATCH /api/admin/users/:id/admin — promote or demote a member as admin
router.patch('/users/:id/admin', async (req, res) => {
  const targetId = Number(req.params.id);
  const makeAdmin = Boolean(req.body?.is_admin);
  if (targetId === req.userId && !makeAdmin) {
    return res.status(400).json({ error: 'You cannot remove your own admin access.' });
  }
  try {
    const { rows } = await pool.query(
      'UPDATE users SET is_admin = $1 WHERE id = $2 RETURNING id, name, is_admin',
      [makeAdmin, targetId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Member not found' });
    res.json({ user: rows[0] });
  } catch {
    res.status(500).json({ error: 'Failed to update admin role' });
  }
});

// DELETE /api/admin/users/:id — remove a non-admin member
router.delete('/users/:id', async (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.userId) {
    return res.status(400).json({ error: 'You cannot delete your own admin account.' });
  }
  try {
    const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1', [targetId]);
    if (rowCount === 0) return res.status(404).json({ error: 'Member not found' });
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to remove member' });
  }
});

export default router;
