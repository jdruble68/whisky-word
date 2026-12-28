import crypto from 'crypto';
import { Router } from 'express';
import { pool } from '../db.js';
import { pushConfigured, sendPushToUser } from '../push.js';

const router = Router();

// Active slots per day of the 7-day spaced repetition plan
const SLOTS_BY_DAY = {
  1: ['morning', 'midday', 'evening'],
  2: ['morning', 'midday', 'evening'],
  3: ['morning', 'evening'],
  4: ['morning', 'evening'],
  5: ['morning'],
  6: ['morning'],
  7: ['morning']
};

function verifyCronSecret(req) {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice(7).trim();

  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getLocalParts(timeZone) {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const parts = Object.fromEntries(formatter.formatToParts(new Date()).map((p) => [p.type, p.value]));
    return {
      dateKey: `${parts.year}-${parts.month}-${parts.day}`,
      minutes: Number(parts.hour) * 60 + Number(parts.minute)
    };
  } catch {
    const now = new Date();
    return {
      dateKey: now.toISOString().slice(0, 10),
      minutes: now.getUTCHours() * 60 + now.getUTCMinutes()
    };
  }
}

function timeToMinutes(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// POST /api/cron/send-reminders
// Protected by: Authorization: Bearer <CRON_SECRET>
router.post('/send-reminders', async (req, res) => {
  if (!verifyCronSecret(req)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!pushConfigured) {
    return res.status(503).json({
      error: 'Web Push VAPID keys are not configured on this server.'
    });
  }

  try {
    const [groupVersesRes, personalVersesRes, usersRes] = await Promise.all([
      pool.query(
        'SELECT group_id, reference FROM verses WHERE owner_user_id IS NULL AND is_active = TRUE'
      ),
      pool.query(
        'SELECT owner_user_id, reference FROM verses WHERE owner_user_id IS NOT NULL AND is_active = TRUE'
      ),
      pool.query(
        `SELECT id, name, active_group_id, reminder_times, push_subscription, last_reminded
         FROM users
         WHERE push_subscription IS NOT NULL`
      )
    ]);

    const verseByGroup = new Map(groupVersesRes.rows.map((v) => [v.group_id, v.reference]));
    const verseByUser = new Map(personalVersesRes.rows.map((v) => [v.owner_user_id, v.reference]));

    const WINDOW_MINUTES = 8; // Matches a */10 or */5 minute cron ping comfortably
    let sent = 0;
    let skipped = 0;
    const details = [];

    for (const user of usersRes.rows) {
      const settings = user.reminder_times || {};
      if (settings.enabled === false) {
        skipped++;
        continue;
      }

      const dayNumber = Math.min(7, Math.max(1, Number(settings.current_day) || 1));
      const activeSlots = SLOTS_BY_DAY[dayNumber] || ['morning'];
      const { dateKey, minutes: nowMinutes } = getLocalParts(settings.timezone);
      const lastReminded = user.last_reminded || {};

      for (const slot of activeSlots) {
        const targetMinutes = timeToMinutes(settings[slot]);
        if (targetMinutes === null) continue;

        const diff = Math.abs(nowMinutes - targetMinutes);
        const alreadySent = lastReminded[slot] === dateKey;

        if (diff <= WINDOW_MINUTES && !alreadySent) {
          const verseRef =
            verseByGroup.get(user.active_group_id) ||
            verseByUser.get(user.id) ||
            'your memory verse';
          const slotLabel = slot.charAt(0).toUpperCase() + slot.slice(1);
          const result = await sendPushToUser(user.id, user.push_subscription, {
            title: `${slotLabel} Check-In · Whiskey & the Word`,
            body: `Day ${dayNumber} check-in for ${verseRef} — tap to test yourself.`,
            url: '/#memorize',
            tag: `checkin-${dateKey}-${slot}`
          });

          if (result.sent) {
            sent++;
            const updatedLast = { ...lastReminded, [slot]: dateKey };
            await pool.query(
              'UPDATE users SET last_reminded = $1::jsonb WHERE id = $2',
              [JSON.stringify(updatedLast), user.id]
            );
            details.push({ user: user.name, slot, dayNumber });
          } else {
            skipped++;
          }
        }
      }
    }

    res.json({
      checked: usersRes.rows.length,
      sent,
      skipped,
      groupVerses: groupVersesRes.rows.length,
      details
    });
  } catch (err) {
    console.error('Cron send-reminders error:', err);
    res.status(500).json({ error: 'Failed to process scheduled reminders' });
  }
});

export default router;
