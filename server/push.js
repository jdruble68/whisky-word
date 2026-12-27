import webpush from 'web-push';
import { pool } from './db.js';

const publicKey = process.env.VAPID_PUBLIC_KEY;
const privateKey = process.env.VAPID_PRIVATE_KEY;
const subject = process.env.VAPID_SUBJECT || 'mailto:admin@whiskeyandword.local';

export const pushConfigured = Boolean(publicKey && privateKey);

if (pushConfigured) {
  webpush.setVapidDetails(subject, publicKey, privateKey);
} else {
  console.warn('Warning: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set. Web Push disabled.');
}

export function getPublicVapidKey() {
  return publicKey || null;
}

export async function sendPushToUser(userId, subscription, payload) {
  if (!pushConfigured || !subscription) {
    return { sent: false, reason: pushConfigured ? 'no_subscription' : 'not_configured' };
  }

  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload));
    return { sent: true };
  } catch (err) {
    // Clean up expired or unsubscribed endpoints automatically
    if (err.statusCode === 404 || err.statusCode === 410) {
      await pool.query('UPDATE users SET push_subscription = NULL WHERE id = $1', [userId]);
      return { sent: false, reason: 'expired_removed' };
    }
    console.error(`Push error for user ${userId}:`, err.message);
    return { sent: false, reason: err.message };
  }
}
