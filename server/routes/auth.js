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

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Create a new profile with Name, Email, and 4-digit PIN (and optional group invite code)
router.post('/auth/register', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const email = rawEmail || null;
  const pin = String(req.body?.pin || '').trim();
  const inviteCode = String(req.body?.inviteCode || '').trim().toUpperCase();

  if (name.length < 2 || name.length > 32) {
    return res.status(400).json({ error: 'Name must be between 2 and 32 characters.' });
  }
  if (email && !isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (!/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: 'PIN must be exactly 4 digits.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (email) {
      const existingEmail = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
        [email]
      );
      if (existingEmail.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'An account with that email already exists.' });
      }
    }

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
      `INSERT INTO users (name, email, pin, is_admin, reminder_times)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, name, email, is_admin, reminder_times, (push_subscription IS NOT NULL) AS has_push, created_at`,
      [name, email, pinHash, isAdmin, JSON.stringify(DEFAULT_REMINDER_TIMES)]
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
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }
    res.status(500).json({ error: 'Could not create profile' });
  } finally {
    client.release();
  }
});

// Log in with Email or Name + 4-digit PIN (rate-limited: 5 attempts -> 15 min lock)
router.post('/auth/login', async (req, res) => {
  const identifier = String(req.body?.identifier || '').trim();
  const legacyUserId = Number(req.body?.userId);
  const pin = String(req.body?.pin || '').trim();

  if ((!identifier && !legacyUserId) || !/^\d{4}$/.test(pin)) {
    return res.status(400).json({ error: 'Enter your email (or name) and 4-digit PIN.' });
  }

  try {
    let targetUserId = legacyUserId || null;

    if (!targetUserId) {
      const byEmail = await pool.query(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [identifier]
      );
      if (byEmail.rows.length > 0) {
        targetUserId = byEmail.rows[0].id;
      } else {
        const byName = await pool.query(
          'SELECT id FROM users WHERE LOWER(name) = LOWER($1)',
          [identifier]
        );
        if (byName.rows.length > 1) {
          return res.status(409).json({
            error: 'Multiple accounts share that name. Please sign in with your email address.'
          });
        }
        if (byName.rows.length === 1) {
          targetUserId = byName.rows[0].id;
        }
      }
    }

    if (!targetUserId) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const { rows } = await pool.query(
      `UPDATE users SET
         pin_attempts = CASE WHEN pin_locked_until IS NULL THEN pin_attempts + 1 ELSE 1 END,
         pin_locked_until = CASE
           WHEN pin_locked_until IS NULL AND pin_attempts + 1 >= $2
           THEN NOW() + make_interval(mins => $3)
         END
       WHERE id = $1 AND (pin_locked_until IS NULL OR pin_locked_until <= NOW())
       RETURNING id, name, email, pin, is_admin, reminder_times, (push_subscription IS NOT NULL) AS has_push,
                 created_at, pin_locked_until`,
      [targetUserId, MAX_PIN_ATTEMPTS, LOCK_MINUTES]
    );
    if (rows.length === 0) {
      const { rowCount } = await pool.query('SELECT 1 FROM users WHERE id = $1', [targetUserId]);
      return rowCount
        ? res.status(429).json({ error: LOCKED_MESSAGE })
        : res.status(401).json({ error: 'Invalid credentials.' });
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
      [targetUserId, isAdmin]
    );

    const user = {
      id: row.id,
      name: row.name,
      email: row.email,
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
      `SELECT id, name, email, is_admin, reminder_times, (push_subscription IS NOT NULL) AS has_push, created_at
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

// Update current user's email or display name
router.patch('/me', requireAuth, async (req, res) => {
  const email = req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() : undefined;
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : undefined;

  if (email !== undefined && email !== '' && !isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (name !== undefined && (name.length < 2 || name.length > 32)) {
    return res.status(400).json({ error: 'Name must be between 2 and 32 characters.' });
  }

  const updates = [];
  const params = [];
  if (email !== undefined) {
    params.push(email || null);
    updates.push(`email = $${params.length}`);
  }
  if (name !== undefined) {
    params.push(name);
    updates.push(`name = $${params.length}`);
  }
  if (updates.length === 0) {
    return res.status(400).json({ error: 'No valid fields to update.' });
  }

  params.push(req.userId);
  try {
    const { rows } = await pool.query(
      `UPDATE users SET ${updates.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, name, email, is_admin, reminder_times, (push_subscription IS NOT NULL) AS has_push, created_at`,
      params
    );
    res.json({ user: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That email is already in use.' });
    }
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// DELETE /api/me — Play Store required self-service account deletion
router.delete('/me', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Remove any groups where this user is the sole remaining member
    await client.query(
      `DELETE FROM groups g
       WHERE g.id IN (
         SELECT gm.group_id FROM group_members gm WHERE gm.user_id = $1
       )
       AND NOT EXISTS (
         SELECT 1 FROM group_members gm2
         WHERE gm2.group_id = g.id AND gm2.user_id != $1 AND gm2.status = 'active'
       )`,
      [req.userId]
    );
    await client.query('DELETE FROM users WHERE id = $1', [req.userId]);
    await client.query('COMMIT');
    res.json({ deleted: true });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Failed to delete account' });
  } finally {
    client.release();
  }
});

export default router;
