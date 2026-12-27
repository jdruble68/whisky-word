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
    `);

    // Seed initial group quick-pick chips if none exist yet
    const quickRes = await client.query(
      'SELECT id FROM quick_verses WHERE owner_user_id IS NULL LIMIT 1'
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
          'INSERT INTO quick_verses (reference, owner_user_id) VALUES ($1, NULL)',
          [ref]
        );
      }
    }

    // Promote configured admin profile automatically
    if (DEFAULT_ADMIN_NAME) {
      await client.query(
        'UPDATE users SET is_admin = TRUE WHERE LOWER(name) = LOWER($1)',
        [DEFAULT_ADMIN_NAME]
      );
    }

    // Seed an initial Group Verse of the Week if none exists yet
    const { rows } = await client.query(
      'SELECT id FROM verses WHERE owner_user_id IS NULL LIMIT 1'
    );
    if (rows.length === 0) {
      await client.query(
        `INSERT INTO verses (reference, text, translation, week_start_date, owner_user_id, is_active)
         VALUES ($1, $2, $3, CURRENT_DATE, NULL, TRUE)`,
        [
          'Proverbs 27:17',
          'Iron sharpens iron; so a man sharpens his friend’s countenance.',
          'WEB'
        ]
      );
    }

    console.log('Database schema initialized.');
  } finally {
    client.release();
  }
}
