import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';
import { resolveGroupContext } from '../groupContext.js';

const router = Router();
router.use(requireAuth, resolveGroupContext);

const VALID_TYPES = ['note', 'insight', 'pour'];

// POST /api/reports — report inappropriate user-generated content
router.post('/', async (req, res) => {
  const targetType = String(req.body?.target_type || '').trim();
  const targetId = Number(req.body?.target_id);
  const reason = String(req.body?.reason || '').trim().slice(0, 300) || 'Inappropriate content';

  if (!VALID_TYPES.includes(targetType) || !Number.isInteger(targetId) || targetId <= 0) {
    return res.status(400).json({ error: 'Invalid report target.' });
  }

  try {
    await pool.query(
      `INSERT INTO content_reports (reporter_user_id, group_id, target_type, target_id, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [req.userId, req.groupId, targetType, targetId, reason]
    );
    res.status(201).json({ reported: true });
  } catch {
    res.status(500).json({ error: 'Failed to submit report' });
  }
});

export default router;
