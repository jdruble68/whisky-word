import { Router } from 'express';
import { pool, DEFAULT_REMINDER_TIMES, DEFAULT_ADMIN_NAME } from '../db.js';
import { hashPin, verifyPin, signToken, requireAuth } from '../auth.js';

const router = Router();

const MAX_PIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const LOCKED_MESSAGE = `Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes.`;

function isConfiguredAdminName(name) {
  return Boolean(DEFAULT_ADMIN_NAME && name.trim().toLowerCase() === DEFAULT_ADMIN_NAME.toLowerCase());
}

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

// Create a new profile with a 4-digit PIN (and optional group invite code)
router.post('/auth/register', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const pin = String(req.body?.pin || '').trim();
  const inviteCode = String(req.body?.inviteCode || '').trim().toUpperCase();

  if (name.length < 2 || name.length > 32) {
    return res.status(400).json({ error: 'Name must be between 2 and 32 characters.' });
  }
  if (!/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: 'PIN must be exactly 4 digits.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let targetGroup = null;
    if (inviteCode) {
      const gRes = await client.query(
        'SELECT id, name, join_policy FROM groups WHERE UPPER(invite_code) = $1',
        [inviteCode]
      );
      if (gRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Invalid invite code. Check with your group leader.' });
      }
      targetGroup = gRes.rows[0];
    }

    const pinHash = hashPin(pin);
    const isAdmin = isConfiguredAdminName(name);
    const { rows } = await client.query(
      `INSERT INTO users (name, pin, is_admin, reminder_times)
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING id, name, is_admin, reminder_times, (push_subscription IS NOT NULL) AS has_push, created_at`,
      [name, pinHash, isAdmin, JSON.stringify(DEFAULT_REMINDER_TIMES)]
    );
    const user = rows[0];

    let joinStatus = null;
    if (targetGroup) {
      joinStatus = targetGroup.join_policy === 'request_approval' ? 'pending' : 'active';
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role, status)
         VALUES ($1, $2, 'member', $3)`,
        [targetGroup.id, user.id, joinStatus]
      );
      if (joinStatus === 'active') {
        await client.query('UPDATE users SET active_group_id = $1 WHERE id = $2', [
          targetGroup.id,
          user.id
        ]);
      }
    }

    await client.query('COMMIT');
    const token = signToken(user.id, user.name);
    res.status(201).json({ token, user, joinStatus });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A profile with that name already exists.' });
    }
    res.status(500).json({ error: 'Could not create profile' });
  } finally {
    client.release();
  }
});

// Log in with existing profile + 4-digit PIN (rate-limited: 5 attempts -> 15 min lock)
router.post('/auth/login', async (req, res) => {
  const userId = Number(req.body?.userId);
  const pin = String(req.body?.pin || '').trim();

  if (!userId || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: 'Select a profile and enter your 4-digit PIN.' });
  }

  try {
    // Count the attempt before checking the PIN, in one statement, so parallel
    // guesses cannot slip past the limit. An expired lock starts a fresh count.
    const { rows } = await pool.query(
      `UPDATE users SET
         pin_attempts = CASE WHEN pin_locked_until IS NULL THEN pin_attempts + 1 ELSE 1 END,
         pin_locked_until = CASE
           WHEN pin_locked_until IS NULL AND pin_attempts + 1 >= $2
           THEN NOW() + make_interval(mins => $3)
         END
       WHERE id = $1 AND (pin_locked_until IS NULL OR pin_locked_until <= NOW())
       RETURNING id, name, pin, is_admin, reminder_times, (push_subscription IS NOT NULL) AS has_push,
                 created_at, pin_locked_until`,
      [userId, MAX_PIN_ATTEMPTS, LOCK_MINUTES]
    );
    if (rows.length === 0) {
      const { rowCount } = await pool.query('SELECT 1 FROM users WHERE id = $1', [userId]);
      return rowCount
        ? res.status(429).json({ error: LOCKED_MESSAGE })
        : res.status(404).json({ error: 'Profile not found.' });
    }
    const row = rows[0];
    if (!verifyPin(pin, row.pin)) {
      return row.pin_locked_until
        ? res.status(429).json({ error: LOCKED_MESSAGE })
        : res.status(401).json({ error: 'Incorrect PIN.' });
    }

    let isAdmin = Boolean(row.is_admin);
    const shouldPromote = !isAdmin && isConfiguredAdminName(row.name);
    if (shouldPromote) isAdmin = true;

    await pool.query(
      'UPDATE users SET pin_attempts = 0, pin_locked_until = NULL, is_admin = $2 WHERE id = $1',
      [userId, isAdmin]
    );

    const user = {
      id: row.id,
      name: row.name,
      is_admin: isAdmin,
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
      `SELECT id, name, is_admin, reminder_times, (push_subscription IS NOT NULL) AS has_push, created_at
       FROM users WHERE id = $1`,
      [req.userId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Profile not found' });
    }
    const user = rows[0];
    if (!user.is_admin && isConfiguredAdminName(user.name)) {
      await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [user.id]);
      user.is_admin = true;
    }
    res.json({ user });
  } catch {
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

export default router;
