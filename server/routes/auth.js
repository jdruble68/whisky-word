import { Router } from 'express';
import { pool, DEFAULT_REMINDER_TIMES } from '../db.js';
import { hashPin, verifyPin, signToken, requireAuth } from '../auth.js';

const router = Router();

// Public list of group member names (never exposes PIN hash or push tokens)
router.get('/users', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, name, created_at FROM users ORDER BY name ASC'
    );
    res.json({ users: rows });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load profiles' });
  }
});

// Create a new profile with a 4-digit PIN
router.post('/auth/register', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const pin = String(req.body?.pin || '').trim();

  if (name.length < 2 || name.length > 32) {
    return res.status(400).json({ error: 'Name must be between 2 and 32 characters.' });
  }
  if (!/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: 'PIN must be exactly 4 digits.' });
  }

  try {
    const pinHash = hashPin(pin);
    const { rows } = await pool.query(
      `INSERT INTO users (name, pin, reminder_times)
       VALUES ($1, $2, $3::jsonb)
       RETURNING id, name, reminder_times, (push_subscription IS NOT NULL) AS has_push, created_at`,
      [name, pinHash, JSON.stringify(DEFAULT_REMINDER_TIMES)]
    );
    const user = rows[0];
    const token = signToken(user.id, user.name);
    res.status(201).json({ token, user });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A profile with that name already exists.' });
    }
    res.status(500).json({ error: 'Could not create profile' });
  }
});

// Log in with existing profile + 4-digit PIN
router.post('/auth/login', async (req, res) => {
  const userId = Number(req.body?.userId);
  const pin = String(req.body?.pin || '').trim();

  if (!userId || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: 'Select a profile and enter your 4-digit PIN.' });
  }

  try {
    const { rows } = await pool.query(
      `SELECT id, name, pin, reminder_times, (push_subscription IS NOT NULL) AS has_push, created_at
       FROM users
       WHERE id = $1`,
      [userId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Profile not found.' });
    }
    const row = rows[0];
    if (!verifyPin(pin, row.pin)) {
      return res.status(401).json({ error: 'Incorrect PIN.' });
    }

    const user = {
      id: row.id,
      name: row.name,
      reminder_times: row.reminder_times,
      has_push: row.has_push,
      created_at: row.created_at
    };
    const token = signToken(user.id, user.name);
    res.json({ token, user });
  } catch {
    res.status(500).json({ error: 'Login failed' });
  }
});

// Current authenticated profile
router.get('/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, reminder_times, (push_subscription IS NOT NULL) AS has_push, created_at
       FROM users WHERE id = $1`,
      [req.userId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Profile not found' });
    }
    res.json({ user: rows[0] });
  } catch {
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

export default router;
