import { Router } from 'express';
import { pool, generateInviteCode } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

async function requireGroupAdmin(req, res, next) {
  const groupId = Number(req.params.id);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ error: 'Invalid group ID' });
  }
  try {
    const { rows } = await pool.query(
      `SELECT role FROM group_members
       WHERE group_id = $1 AND user_id = $2 AND status = 'active'`,
      [groupId, req.userId]
    );
    if (rows.length === 0 || rows[0].role !== 'admin') {
      return res.status(403).json({ error: 'Group admin access required.' });
    }
    req.targetGroupId = groupId;
    next();
  } catch {
    res.status(500).json({ error: 'Authorization check failed' });
  }
}

async function createUniqueInviteCode(client, name) {
  const prefix = String(name || 'WORD').replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || 'WORD';
  for (let i = 0; i < 8; i++) {
    const code = generateInviteCode(prefix);
    const { rowCount } = await client.query('SELECT 1 FROM groups WHERE invite_code = $1', [code]);
    if (rowCount === 0) return code;
  }
  return generateInviteCode('GRP');
}

// GET /api/groups/mine — active groups, pending requests, and activeGroupId
router.get('/mine', async (req, res) => {
  try {
    const userRes = await pool.query('SELECT active_group_id FROM users WHERE id = $1', [req.userId]);
    const savedActiveId = userRes.rows[0]?.active_group_id || null;

    const activeRes = await pool.query(
      `SELECT g.id, g.name, g.description, g.join_policy, g.is_discoverable, g.show_pours, g.created_at,
              gm.role, gm.joined_at,
              CASE WHEN gm.role = 'admin' THEN g.invite_code ELSE NULL END AS invite_code,
              (SELECT COUNT(*)::int FROM group_members m2 WHERE m2.group_id = g.id AND m2.status = 'active') AS member_count,
              CASE WHEN gm.role = 'admin'
                   THEN (SELECT COUNT(*)::int FROM group_members m3 WHERE m3.group_id = g.id AND m3.status = 'pending')
                   ELSE 0
              END AS pending_count
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = $1 AND gm.status = 'active'
       ORDER BY gm.joined_at ASC`,
      [req.userId]
    );

    const pendingRes = await pool.query(
      `SELECT g.id, g.name, g.description, gm.joined_at AS requested_at
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = $1 AND gm.status = 'pending'
       ORDER BY gm.joined_at DESC`,
      [req.userId]
    );

    const groups = activeRes.rows;
    const activeGroupId =
      groups.find((g) => g.id === savedActiveId)?.id || groups[0]?.id || null;

    res.json({ groups, pending: pendingRes.rows, activeGroupId });
  } catch {
    res.status(500).json({ error: 'Failed to load groups' });
  }
});

// GET /api/groups/discover?q= — browse discoverable groups user hasn't joined
router.get('/discover', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const params = [req.userId];
  let searchFilter = '';
  if (q) {
    params.push(`%${q}%`);
    searchFilter = `AND (g.name ILIKE $2 OR COALESCE(g.description, '') ILIKE $2)`;
  }

  try {
    const { rows } = await pool.query(
      `SELECT g.id, g.name, g.description, g.join_policy,
              (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = g.id AND gm.status = 'active') AS member_count
       FROM groups g
       WHERE g.is_discoverable = TRUE
         AND NOT EXISTS (
           SELECT 1 FROM group_members gm
           WHERE gm.group_id = g.id AND gm.user_id = $1
         )
         ${searchFilter}
       ORDER BY member_count DESC, g.created_at DESC
       LIMIT 30`,
      params
    );
    res.json({ groups: rows });
  } catch {
    res.status(500).json({ error: 'Failed to discover groups' });
  }
});

// POST /api/groups — start a new group
router.post('/', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim().slice(0, 240) || null;
  const joinPolicy =
    req.body?.join_policy === 'request_approval' ? 'request_approval' : 'invite_only';
  const isDiscoverable = Boolean(req.body?.is_discoverable);
  const showPours = req.body?.show_pours !== false;

  if (name.length < 2 || name.length > 60) {
    return res.status(400).json({ error: 'Group name must be between 2 and 60 characters.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inviteCode = await createUniqueInviteCode(client, name);
    const { rows } = await client.query(
      `INSERT INTO groups (name, description, invite_code, join_policy, is_discoverable, show_pours, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, description, invite_code, join_policy, is_discoverable, show_pours, created_at`,
      [name, description, inviteCode, joinPolicy, isDiscoverable, showPours, req.userId]
    );
    const group = rows[0];

    await client.query(
      `INSERT INTO group_members (group_id, user_id, role, status)
       VALUES ($1, $2, 'admin', 'active')`,
      [group.id, req.userId]
    );

    await client.query(
      'UPDATE users SET active_group_id = $1 WHERE id = $2',
      [group.id, req.userId]
    );

    const defaults = [
      'Proverbs 27:17',
      'John 3:16',
      'Psalm 23:1-3',
      'Romans 8:28',
      'Philippians 4:6-7',
      'Joshua 1:9'
    ];
    for (const ref of defaults) {
      await client.query(
        'INSERT INTO quick_verses (reference, owner_user_id, group_id) VALUES ($1, NULL, $2)',
        [ref, group.id]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({
      group: { ...group, role: 'admin', member_count: 1, pending_count: 0 }
    });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Failed to create group' });
  } finally {
    client.release();
  }
});

// POST /api/groups/join — join (or request to join) via invite code
router.post('/join', async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: 'Enter an invite code.' });
  }

  const client = await pool.connect();
  try {
    const groupRes = await client.query(
      'SELECT id, name, description, join_policy FROM groups WHERE UPPER(invite_code) = $1',
      [code]
    );
    if (groupRes.rows.length === 0) {
      return res.status(404).json({ error: 'Invalid invite code. Check with your group leader.' });
    }
    const group = groupRes.rows[0];

    const existing = await client.query(
      'SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2',
      [group.id, req.userId]
    );
    if (existing.rows.length > 0) {
      const currentStatus = existing.rows[0].status;
      if (currentStatus === 'active') {
        await client.query('UPDATE users SET active_group_id = $1 WHERE id = $2', [group.id, req.userId]);
      }
      return res.json({ status: currentStatus, group, alreadyMember: true });
    }

    const nextStatus = group.join_policy === 'request_approval' ? 'pending' : 'active';
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO group_members (group_id, user_id, role, status)
       VALUES ($1, $2, 'member', $3)`,
      [group.id, req.userId, nextStatus]
    );
    if (nextStatus === 'active') {
      await client.query('UPDATE users SET active_group_id = $1 WHERE id = $2', [group.id, req.userId]);
    }
    await client.query('COMMIT');

    res.status(201).json({ status: nextStatus, group });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Failed to join group' });
  } finally {
    client.release();
  }
});

// POST /api/groups/:id/request — request to join a discoverable group
router.post('/:id/request', async (req, res) => {
  const groupId = Number(req.params.id);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ error: 'Invalid group ID' });
  }

  try {
    const groupRes = await pool.query(
      'SELECT id, name, is_discoverable FROM groups WHERE id = $1',
      [groupId]
    );
    if (groupRes.rows.length === 0 || !groupRes.rows[0].is_discoverable) {
      return res.status(404).json({ error: 'Group not found or not open for requests.' });
    }

    const existing = await pool.query(
      'SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2',
      [groupId, req.userId]
    );
    if (existing.rows.length > 0) {
      return res.json({ status: existing.rows[0].status, group: groupRes.rows[0] });
    }

    await pool.query(
      `INSERT INTO group_members (group_id, user_id, role, status)
       VALUES ($1, $2, 'member', 'pending')`,
      [groupId, req.userId]
    );
    res.status(201).json({ status: 'pending', group: groupRes.rows[0] });
  } catch {
    res.status(500).json({ error: 'Failed to send join request' });
  }
});

// PUT /api/groups/active — switch active group
router.put('/active', async (req, res) => {
  const groupId = Number(req.body?.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ error: 'Invalid group ID' });
  }
  try {
    const { rowCount } = await pool.query(
      `SELECT 1 FROM group_members
       WHERE group_id = $1 AND user_id = $2 AND status = 'active'`,
      [groupId, req.userId]
    );
    if (rowCount === 0) {
      return res.status(403).json({ error: 'You are not an active member of this group.' });
    }
    await pool.query('UPDATE users SET active_group_id = $1 WHERE id = $2', [groupId, req.userId]);
    res.json({ activeGroupId: groupId });
  } catch {
    res.status(500).json({ error: 'Failed to switch group' });
  }
});

// DELETE /api/groups/:id/leave — leave a group
router.delete('/:id/leave', async (req, res) => {
  const groupId = Number(req.params.id);
  try {
    const memberRes = await pool.query(
      'SELECT role, status FROM group_members WHERE group_id = $1 AND user_id = $2',
      [groupId, req.userId]
    );
    if (memberRes.rows.length === 0) {
      return res.status(404).json({ error: 'Not a member of this group.' });
    }
    if (memberRes.rows[0].role === 'admin' && memberRes.rows[0].status === 'active') {
      const otherAdmins = await pool.query(
        `SELECT 1 FROM group_members
         WHERE group_id = $1 AND user_id != $2 AND role = 'admin' AND status = 'active' LIMIT 1`,
        [groupId, req.userId]
      );
      const otherMembers = await pool.query(
        `SELECT 1 FROM group_members
         WHERE group_id = $1 AND user_id != $2 AND status = 'active' LIMIT 1`,
        [groupId, req.userId]
      );
      if (otherMembers.rows.length > 0 && otherAdmins.rows.length === 0) {
        return res.status(400).json({
          error: 'Promote another member to Group Admin before leaving.'
        });
      }
    }

    await pool.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [
      groupId,
      req.userId
    ]);
    await pool.query(
      `UPDATE users SET active_group_id = (
         SELECT group_id FROM group_members
         WHERE user_id = $1 AND status = 'active'
         ORDER BY joined_at ASC LIMIT 1
       ) WHERE id = $1 AND active_group_id = $2`,
      [req.userId, groupId]
    );
    res.json({ left: true });
  } catch {
    res.status(500).json({ error: 'Failed to leave group' });
  }
});

// --- Group Admin Management ---

// GET /api/groups/:id/members
router.get('/:id/members', requireGroupAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.name, gm.role, gm.status, gm.joined_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1
       ORDER BY (gm.status = 'pending') DESC, (gm.role = 'admin') DESC, u.name ASC`,
      [req.targetGroupId]
    );
    res.json({
      active: rows.filter((r) => r.status === 'active'),
      pending: rows.filter((r) => r.status === 'pending')
    });
  } catch {
    res.status(500).json({ error: 'Failed to load group members' });
  }
});

// POST /api/groups/:id/members/:userId/approve
router.post('/:id/members/:userId/approve', requireGroupAdmin, async (req, res) => {
  const targetUserId = Number(req.params.userId);
  try {
    const { rowCount } = await pool.query(
      `UPDATE group_members SET status = 'active', joined_at = NOW()
       WHERE group_id = $1 AND user_id = $2 AND status = 'pending'`,
      [req.targetGroupId, targetUserId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Pending request not found' });
    await pool.query(
      'UPDATE users SET active_group_id = COALESCE(active_group_id, $1) WHERE id = $2',
      [req.targetGroupId, targetUserId]
    );
    res.json({ approved: true });
  } catch {
    res.status(500).json({ error: 'Failed to approve member' });
  }
});

// POST /api/groups/:id/members/:userId/decline
router.post('/:id/members/:userId/decline', requireGroupAdmin, async (req, res) => {
  const targetUserId = Number(req.params.userId);
  try {
    const { rowCount } = await pool.query(
      `DELETE FROM group_members WHERE group_id = $1 AND user_id = $2 AND status = 'pending'`,
      [req.targetGroupId, targetUserId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Pending request not found' });
    res.json({ declined: true });
  } catch {
    res.status(500).json({ error: 'Failed to decline request' });
  }
});

// PATCH /api/groups/:id/members/:userId/role
router.patch('/:id/members/:userId/role', requireGroupAdmin, async (req, res) => {
  const targetUserId = Number(req.params.userId);
  const role = req.body?.role === 'admin' ? 'admin' : 'member';
  if (targetUserId === req.userId && role !== 'admin') {
    return res.status(400).json({ error: 'You cannot remove your own Group Admin role.' });
  }
  try {
    const { rowCount } = await pool.query(
      `UPDATE group_members SET role = $1
       WHERE group_id = $2 AND user_id = $3 AND status = 'active'`,
      [role, req.targetGroupId, targetUserId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Member not found' });
    res.json({ updated: true, role });
  } catch {
    res.status(500).json({ error: 'Failed to update role' });
  }
});

// DELETE /api/groups/:id/members/:userId
router.delete('/:id/members/:userId', requireGroupAdmin, async (req, res) => {
  const targetUserId = Number(req.params.userId);
  if (targetUserId === req.userId) {
    return res.status(400).json({ error: 'Use Leave Group to remove yourself.' });
  }
  try {
    const { rowCount } = await pool.query(
      'DELETE FROM group_members WHERE group_id = $1 AND user_id = $2',
      [req.targetGroupId, targetUserId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Member not found' });
    await pool.query(
      `UPDATE users SET active_group_id = (
         SELECT group_id FROM group_members
         WHERE user_id = $1 AND status = 'active'
         ORDER BY joined_at ASC LIMIT 1
       ) WHERE id = $1 AND active_group_id = $2`,
      [targetUserId, req.targetGroupId]
    );
    res.json({ removed: true });
  } catch {
    res.status(500).json({ error: 'Failed to remove member' });
  }
});

// POST /api/groups/:id/regenerate-code
router.post('/:id/regenerate-code', requireGroupAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    const groupRes = await client.query('SELECT name FROM groups WHERE id = $1', [req.targetGroupId]);
    if (groupRes.rows.length === 0) return res.status(404).json({ error: 'Group not found' });
    const newCode = await createUniqueInviteCode(client, groupRes.rows[0].name);
    await client.query('UPDATE groups SET invite_code = $1 WHERE id = $2', [
      newCode,
      req.targetGroupId
    ]);
    res.json({ invite_code: newCode });
  } catch {
    res.status(500).json({ error: 'Failed to regenerate invite code' });
  } finally {
    client.release();
  }
});

// PATCH /api/groups/:id — update group settings
router.patch('/:id', requireGroupAdmin, async (req, res) => {
  const updates = [];
  const params = [];

  if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
    params.push(req.body.name.trim().slice(0, 60));
    updates.push(`name = $${params.length}`);
  }
  if (typeof req.body?.description === 'string') {
    params.push(req.body.description.trim().slice(0, 240) || null);
    updates.push(`description = $${params.length}`);
  }
  if (req.body?.join_policy === 'invite_only' || req.body?.join_policy === 'request_approval') {
    params.push(req.body.join_policy);
    updates.push(`join_policy = $${params.length}`);
  }
  if (typeof req.body?.is_discoverable === 'boolean') {
    params.push(req.body.is_discoverable);
    updates.push(`is_discoverable = $${params.length}`);
  }
  if (typeof req.body?.show_pours === 'boolean') {
    params.push(req.body.show_pours);
    updates.push(`show_pours = $${params.length}`);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No valid fields to update.' });
  }

  params.push(req.targetGroupId);
  try {
    const { rows } = await pool.query(
      `UPDATE groups SET ${updates.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, name, description, invite_code, join_policy, is_discoverable, show_pours`,
      params
    );
    res.json({ group: rows[0] });
  } catch {
    res.status(500).json({ error: 'Failed to update group' });
  }
});

export default router;
