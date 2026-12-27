import { Router } from 'express';
import { pool, DEFAULT_REMINDER_TIMES } from '../db.js';
import { requireAuth } from '../auth.js';
import { getPublicVapidKey, pushConfigured, sendPushToUser } from '../push.js';

const router = Router();

// Public endpoint so the browser can subscribe to Web Push
router.get('/vapid-public-key', (_req, res) => {
  res.json({
    configured: pushConfigured,
    publicKey: getPublicVapidKey()
  });
});

// PUT /api/reminders/settings
router.put('/settings', requireAuth, async (req, res) => {
  const body = req.body || {};
  const validTime = (val, fallback) =>
    typeof val === 'string' && /^\d{2}:\d{2}$/.test(val) ? val : fallback;

  try {
    const existingRes = await pool.query(
      'SELECT reminder_times FROM users WHERE id = $1',
      [req.userId]
    );
    const current = { ...DEFAULT_REMINDER_TIMES, ...(existingRes.rows[0]?.reminder_times || {}) };
    const updated = {
      morning: validTime(body.morning, current.morning),
      midday: validTime(body.midday, current.midday),
      evening: validTime(body.evening, current.evening),
      timezone: typeof body.timezone === 'string' && body.timezone.length < 64 ? body.timezone : current.timezone,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
      current_day:
        Number.isInteger(Number(body.current_day)) && Number(body.current_day) >= 1 && Number(body.current_day) <= 7
          ? Number(body.current_day)
          : current.current_day
    };

    await pool.query(
      'UPDATE users SET reminder_times = $1::jsonb WHERE id = $2',
      [JSON.stringify(updated), req.userId]
    );
    res.json({ reminder_times: updated });
  } catch {
    res.status(500).json({ error: 'Failed to save reminder settings' });
  }
});

// POST /api/reminders/subscribe
router.post('/subscribe', requireAuth, async (req, res) => {
  const subscription = req.body?.subscription;
  if (!subscription || !subscription.endpoint) {
    return res.status(400).json({ error: 'Valid push subscription required.' });
  }

  try {
    await pool.query(
      'UPDATE users SET push_subscription = $1::jsonb WHERE id = $2',
      [JSON.stringify(subscription), req.userId]
    );
    res.json({ subscribed: true });
  } catch {
    res.status(500).json({ error: 'Failed to save push subscription' });
  }
});

// DELETE /api/reminders/subscribe
router.delete('/subscribe', requireAuth, async (req, res) => {
  try {
    await pool.query('UPDATE users SET push_subscription = NULL WHERE id = $1', [req.userId]);
    res.json({ subscribed: false });
  } catch {
    res.status(500).json({ error: 'Failed to unsubscribe' });
  }
});

// POST /api/reminders/test
router.post('/test', requireAuth, async (req, res) => {
  try {
    const userRes = await pool.query(
      'SELECT name, reminder_times, push_subscription FROM users WHERE id = $1',
      [req.userId]
    );
    const user = userRes.rows[0];
    if (!user?.push_subscription) {
      return res.status(400).json({ error: 'Subscribe to notifications first.' });
    }

    const verseRes = await pool.query(
      'SELECT reference FROM verses WHERE owner_user_id IS NULL AND is_active = TRUE ORDER BY id DESC LIMIT 1'
    );
    const ref = verseRes.rows[0]?.reference || 'your Verse of the Week';
    const day = user.reminder_times?.current_day || 1;

    const result = await sendPushToUser(req.userId, user.push_subscription, {
      title: 'Whiskey & the Word',
      body: `Day ${day} check-in for ${ref} — tap to test yourself.`,
      url: '/#memorize'
    });

    if (!result.sent) {
      return res.status(500).json({ error: `Push failed: ${result.reason}` });
    }
    res.json({ sent: true });
  } catch {
    res.status(500).json({ error: 'Failed to send test push' });
  }
});

export default router;
