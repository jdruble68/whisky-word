import crypto from 'crypto';
import pg from 'pg';

const { Pool } = pg;

const isLocalhost =
  !process.env.DATABASE_URL ||
  process.env.DATABASE_URL.includes('localhost') ||
  process.env.DATABASE_URL.includes('127.0.0.1');

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocalhost ? false : { rejectUnauthorized: false }
});

export const DEFAULT_ADMIN_NAME = (process.env.ADMIN_NAME || 'Jonathan Ruble').trim();
export const DEFAULT_GROUP_NAME = (process.env.DEFAULT_GROUP_NAME || 'Whiskey & the Word').trim();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateInviteCode(prefix = 'WORD') {
  let suffix = '';
  const bytes = crypto.randomBytes(4);
  for (let i = 0; i < 4; i++) {
    suffix += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  const cleanPrefix = String(prefix || 'WORD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'WORD';
  return `${cleanPrefix}-${suffix}`;
}

export const DEFAULT_REMINDER_TIMES = {
  morning: '07:30',
  midday: '12:30',
  evening: '20:30',
  timezone: 'America/New_York',
  enabled: true,
  current_day: 1
};

export async function initDatabase() {
  if (!process.env.DATABASE_URL) {
    console.warn('Warning: DATABASE_URL is not set. Skipping database initialization.');
    return;
  }

  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        pin TEXT NOT NULL,
        is_admin BOOLEAN NOT NULL DEFAULT FALSE,
        reminder_times JSONB NOT NULL DEFAULT '{"morning":"07:30","midday":"12:30","evening":"20:30","timezone":"America/New_York","enabled":true,"current_day":1}'::jsonb,
        push_subscription JSONB,
        last_reminded JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_name_key;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (LOWER(email)) WHERE email IS NOT NULL;

      -- Wrong-PIN tracking (added after the first release, so ALTER existing tables)
      ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_attempts INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_locked_until TIMESTAMPTZ;

      CREATE TABLE IF NOT EXISTS notes (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
        is_shared BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_notes_user_created ON notes(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_notes_shared ON notes(is_shared, created_at DESC);

      CREATE TABLE IF NOT EXISTS verses (
        id SERIAL PRIMARY KEY,
        reference TEXT NOT NULL,
        text TEXT NOT NULL,
        translation TEXT NOT NULL DEFAULT 'WEB',
        week_start_date DATE NOT NULL DEFAULT CURRENT_DATE,
        owner_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        is_active BOOLEAN NOT NULL DEFAULT FALSE
      );

      ALTER TABLE verses ADD COLUMN IF NOT EXISTS owner_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;

      CREATE TABLE IF NOT EXISTS memorization_progress (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        verse_id INTEGER NOT NULL REFERENCES verses(id) ON DELETE CASCADE,
        day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 7),
        completed_count INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, verse_id, day_number)
      );

      CREATE TABLE IF NOT EXISTS quick_verses (
        id SERIAL PRIMARY KEY,
        reference TEXT NOT NULL,
        owner_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS pours (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Whiskey',
        distillery TEXT,
        notes TEXT,
        added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS pour_ratings (
        id SERIAL PRIMARY KEY,
        pour_id INTEGER NOT NULL REFERENCES pours(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
        comment TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (pour_id, user_id)
      );

      -- Multi-group support
      CREATE TABLE IF NOT EXISTS groups (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        invite_code TEXT NOT NULL UNIQUE,
        join_policy TEXT NOT NULL DEFAULT 'invite_only' CHECK (join_policy IN ('invite_only', 'request_approval')),
        is_discoverable BOOLEAN NOT NULL DEFAULT FALSE,
        show_pours BOOLEAN NOT NULL DEFAULT TRUE,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE groups ADD COLUMN IF NOT EXISTS show_pours BOOLEAN NOT NULL DEFAULT TRUE;

      CREATE TABLE IF NOT EXISTS group_members (
        id SERIAL PRIMARY KEY,
        group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending')),
        joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (group_id, user_id)
      );

      CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id, status);
      CREATE INDEX IF NOT EXISTS idx_group_members_group ON group_members(group_id, status);

      ALTER TABLE users ADD COLUMN IF NOT EXISTS active_group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL;
      ALTER TABLE notes ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE;
      ALTER TABLE verses ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE;
      ALTER TABLE quick_verses ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE;
      ALTER TABLE pours ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE;

      CREATE INDEX IF NOT EXISTS idx_notes_group_shared ON notes(group_id, is_shared, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_verses_group_active ON verses(group_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_pours_group ON pours(group_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS note_categories (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, name)
      );

      ALTER TABLE notes ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES note_categories(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_notes_user_category ON notes(user_id, category_id);

      CREATE TABLE IF NOT EXISTS verse_insights (
        id SERIAL PRIMARY KEY,
        verse_id INTEGER NOT NULL REFERENCES verses(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_verse_insights_verse ON verse_insights(verse_id, is_pinned DESC, created_at ASC);

      CREATE TABLE IF NOT EXISTS content_reports (
        id SERIAL PRIMARY KEY,
        reporter_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
        target_type TEXT NOT NULL CHECK (target_type IN ('note', 'insight', 'pour')),
        target_id INTEGER NOT NULL,
        reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Promote configured admin profile automatically
    if (DEFAULT_ADMIN_NAME) {
      await client.query(
        'UPDATE users SET is_admin = TRUE WHERE LOWER(name) = LOWER($1)',
        [DEFAULT_ADMIN_NAME]
      );
    }

    // Ensure at least one founding group exists and migrate any legacy global data into it
    let foundingGroupId;
    const groupCheck = await client.query('SELECT id FROM groups ORDER BY id ASC LIMIT 1');
    if (groupCheck.rows.length === 0) {
      const adminUserRes = await client.query(
        'SELECT id FROM users WHERE is_admin = TRUE ORDER BY id ASC LIMIT 1'
      );
      const firstUserRes =
        adminUserRes.rows.length > 0
          ? adminUserRes
          : await client.query('SELECT id FROM users ORDER BY id ASC LIMIT 1');
      const createdBy = firstUserRes.rows[0]?.id || null;

      const created = await client.query(
        `INSERT INTO groups (name, description, invite_code, join_policy, is_discoverable, created_by)
         VALUES ($1, $2, $3, 'invite_only', TRUE, $4)
         RETURNING id`,
        [
          DEFAULT_GROUP_NAME,
          'Founding men’s group — notes, Scripture memory, and fellowship.',
          generateInviteCode('WORD'),
          createdBy
        ]
      );
      foundingGroupId = created.rows[0].id;

      // Enroll all existing users in the founding group
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role, status)
         SELECT $1, id, CASE WHEN is_admin THEN 'admin' ELSE 'member' END, 'active'
         FROM users
         ON CONFLICT (group_id, user_id) DO NOTHING`,
        [foundingGroupId]
      );

      await client.query(
        'UPDATE users SET active_group_id = $1 WHERE active_group_id IS NULL',
        [foundingGroupId]
      );
    } else {
      foundingGroupId = groupCheck.rows[0].id;
    }

    // Backfill any un-scoped group records into the founding group
    await client.query(
      'UPDATE notes SET group_id = $1 WHERE is_shared = TRUE AND group_id IS NULL',
      [foundingGroupId]
    );
    await client.query(
      'UPDATE verses SET group_id = $1 WHERE owner_user_id IS NULL AND group_id IS NULL',
      [foundingGroupId]
    );
    await client.query(
      'UPDATE quick_verses SET group_id = $1 WHERE owner_user_id IS NULL AND group_id IS NULL',
      [foundingGroupId]
    );
    await client.query(
      'UPDATE pours SET group_id = $1 WHERE group_id IS NULL',
      [foundingGroupId]
    );

    // Seed initial group quick-pick chips if none exist yet for the founding group
    const quickRes = await client.query(
      'SELECT id FROM quick_verses WHERE owner_user_id IS NULL AND group_id = $1 LIMIT 1',
      [foundingGroupId]
    );
    if (quickRes.rows.length === 0) {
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
          [ref, foundingGroupId]
        );
      }
    }

    // Seed an initial Group Verse of the Week if none exists yet for the founding group
    const { rows } = await client.query(
      'SELECT id FROM verses WHERE owner_user_id IS NULL AND group_id = $1 LIMIT 1',
      [foundingGroupId]
    );
    if (rows.length === 0) {
      await client.query(
        `INSERT INTO verses (reference, text, translation, week_start_date, owner_user_id, group_id, is_active)
         VALUES ($1, $2, $3, CURRENT_DATE, NULL, $4, TRUE)`,
        [
          'Proverbs 27:17',
          'Iron sharpens iron; so a man sharpens his friend’s countenance.',
          'WEB',
          foundingGroupId
        ]
      );
    }

    console.log('Database schema initialized.');
  } finally {
    client.release();
  }
}
