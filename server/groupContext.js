import { pool } from './db.js';

/**
 * Resolves the active group for the authenticated user.
 * Reads `X-Group-Id` header or `groupId` query/body param, falling back to
 * `users.active_group_id` or the user's first active group membership.
 *
 * Sets:
 *   req.groupId (number | null)
 *   req.groupRole ('admin' | 'member' | null)
 *   req.isGroupAdmin (boolean)
 */
export async function resolveGroupContext(req, _res, next) {
  try {
    const rawHeader = req.headers['x-group-id'];
    const rawParam = rawHeader || req.query?.groupId || req.body?.groupId;
    const requestedGroupId = rawParam ? Number(rawParam) : null;

    if (requestedGroupId && Number.isInteger(requestedGroupId) && requestedGroupId > 0) {
      const { rows } = await pool.query(
        `SELECT gm.group_id, gm.role
         FROM group_members gm
         WHERE gm.user_id = $1 AND gm.group_id = $2 AND gm.status = 'active'
         LIMIT 1`,
        [req.userId, requestedGroupId]
      );
      if (rows.length > 0) {
        req.groupId = rows[0].group_id;
        req.groupRole = rows[0].role;
        req.isGroupAdmin = rows[0].role === 'admin';
        return next();
      }
    }

    // Fallback: user's saved active_group_id (if active member), else first active group
    const { rows } = await pool.query(
      `SELECT gm.group_id, gm.role
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.user_id = $1 AND gm.status = 'active'
       ORDER BY (gm.group_id = u.active_group_id) DESC NULLS LAST, gm.joined_at ASC
       LIMIT 1`,
      [req.userId]
    );

    if (rows.length > 0) {
      req.groupId = rows[0].group_id;
      req.groupRole = rows[0].role;
      req.isGroupAdmin = rows[0].role === 'admin';
    } else {
      req.groupId = null;
      req.groupRole = null;
      req.isGroupAdmin = false;
    }
    next();
  } catch {
    res.status(500).json({ error: 'Failed to resolve group context' });
  }
}

export function requireActiveGroup(req, res, next) {
  if (!req.groupId) {
    return res.status(403).json({
      error: 'Join or create a group first to access group features.',
      code: 'NO_ACTIVE_GROUP'
    });
  }
  next();
}
