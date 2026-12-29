import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';
import { resolveGroupContext } from '../groupContext.js';

const router = Router();

const BOOK_TO_USFM = {
  gen: 'GEN', genesis: 'GEN',
  ex: 'EXO', exod: 'EXO', exodus: 'EXO',
  lev: 'LEV', leviticus: 'LEV',
  num: 'NUM', numbers: 'NUM',
  deut: 'DEU', deu: 'DEU', deuteronomy: 'DEU',
  josh: 'JOS', jos: 'JOS', joshua: 'JOS',
  judg: 'JDG', jdg: 'JDG', judges: 'JDG',
  ruth: 'RUT', rut: 'RUT',
  '1sam': '1SA', '1sa': '1SA', '1samuel': '1SA',
  '2sam': '2SA', '2sa': '2SA', '2samuel': '2SA',
  '1kings': '1KI', '1kgs': '1KI', '1ki': '1KI',
  '2kings': '2KI', '2kgs': '2KI', '2ki': '2KI',
  '1chron': '1CH', '1chr': '1CH', '1ch': '1CH', '1chronicles': '1CH',
  '2chron': '2CH', '2chr': '2CH', '2ch': '2CH', '2chronicles': '2CH',
  ezra: 'EZR', ezr: 'EZR',
  neh: 'NEH', nehemiah: 'NEH',
  esth: 'EST', est: 'EST', esther: 'EST',
  job: 'JOB',
  ps: 'PSA', psa: 'PSA', psalm: 'PSA', psalms: 'PSA',
  prov: 'PRO', pro: 'PRO', proverbs: 'PRO',
  eccl: 'ECC', ecc: 'ECC', ecclesiastes: 'ECC',
  song: 'SNG', sng: 'SNG', sos: 'SNG', songofsongs: 'SNG', songofsolomon: 'SNG',
  isa: 'ISA', isaiah: 'ISA',
  jer: 'JER', jeremiah: 'JER',
  lam: 'LAM', lamentations: 'LAM',
  ezek: 'EZK', ezk: 'EZK', ezekiel: 'EZK',
  dan: 'DAN', daniel: 'DAN',
  hos: 'HOS', hosea: 'HOS',
  joel: 'JOL', jol: 'JOL',
  amos: 'AMO', amo: 'AMO',
  obad: 'OBA', oba: 'OBA', obadiah: 'OBA',
  jonah: 'JON', jon: 'JON',
  mic: 'MIC', micah: 'MIC',
  nah: 'NAM', nam: 'NAM', nahum: 'NAM',
  hab: 'HAB', habakkuk: 'HAB',
  zeph: 'ZEP', zep: 'ZEP', zephaniah: 'ZEP',
  hag: 'HAG', haggai: 'HAG',
  zech: 'ZEC', zec: 'ZEC', zechariah: 'ZEC',
  mal: 'MAL', malachi: 'MAL',
  matt: 'MAT', mat: 'MAT', matthew: 'MAT',
  mark: 'MRK', mrk: 'MRK', mk: 'MRK',
  luke: 'LUK', luk: 'LUK', lk: 'LUK',
  john: 'JHN', jhn: 'JHN', jn: 'JHN',
  acts: 'ACT', act: 'ACT',
  rom: 'ROM', romans: 'ROM',
  '1cor': '1CO', '1co': '1CO', '1corinthians': '1CO',
  '2cor': '2CO', '2co': '2CO', '2corinthians': '2CO',
  gal: 'GAL', galatians: 'GAL',
  eph: 'EPH', ephesians: 'EPH',
  phil: 'PHP', php: 'PHP', philippians: 'PHP',
  col: 'COL', colossians: 'COL',
  '1thess': '1TH', '1th': '1TH', '1thessalonians': '1TH',
  '2thess': '2TH', '2th': '2TH', '2thessalonians': '2TH',
  '1tim': '1TI', '1ti': '1TI', '1timothy': '1TI',
  '2tim': '2TI', '2ti': '2TI', '2timothy': '2TI',
  titus: 'TIT', tit: 'TIT',
  philem: 'PHM', phm: 'PHM', philemon: 'PHM',
  heb: 'HEB', hebrews: 'HEB',
  jas: 'JAS', jam: 'JAS', james: 'JAS',
  '1pet': '1PE', '1pe': '1PE', '1peter': '1PE',
  '2pet': '2PE', '2pe': '2PE', '2peter': '2PE',
  '1john': '1JN', '1jn': '1JN', '1jhn': '1JN',
  '2john': '2JN', '2jn': '2JN', '2jhn': '2JN',
  '3john': '3JN', '3jn': '3JN', '3jhn': '3JN',
  jude: 'JUD', jud: 'JUD',
  rev: 'REV', revelation: 'REV'
};

async function fetchBsbPassage(rawQuery) {
  const match = rawQuery.match(/^([1-3]?\s*[A-Za-z]+(?:\s+of\s+[A-Za-z]+)?)\s+(\d+)(?::(\d+)(?:\s*-\s*(\d+))?)?$/i);
  if (!match) {
    throw new Error('Could not parse reference. Try e.g. "Ephesians 4:22-24" or "John 3:16".');
  }

  const bookKey = match[1].toLowerCase().replace(/\s+/g, '');
  const usfm = BOOK_TO_USFM[bookKey];
  if (!usfm) {
    throw new Error(`Unknown book "${match[1]}". Try the full book name (e.g. Ephesians).`);
  }

  const chapter = Number(match[2]);
  const startVerse = match[3] ? Number(match[3]) : null;
  const endVerse = match[4] ? Number(match[4]) : startVerse;

  const response = await fetch(`https://bible.helloao.org/api/BSB/${usfm}/${chapter}.json`);
  if (!response.ok) {
    throw new Error('Passage not found in BSB.');
  }
  const data = await response.json();
  const verses = (data.chapter?.content || []).filter((item) => {
    if (item.type !== 'verse') return false;
    if (startVerse === null) return true;
    return item.number >= startVerse && item.number <= endVerse;
  });

  if (verses.length === 0) {
    throw new Error('No verses found for that range in BSB.');
  }

  const text = verses
    .map((v) =>
      (v.content || [])
        .map((part) => {
          if (typeof part === 'string') return part;
          if (part && typeof part.text === 'string') return part.text;
          return '';
        })
        .join(' ')
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  const bookName = data.book?.name || match[1].trim();
  const refLabel =
    startVerse === null
      ? `${bookName} ${chapter}`
      : endVerse && endVerse !== startVerse
      ? `${bookName} ${chapter}:${startVerse}-${endVerse}`
      : `${bookName} ${chapter}:${startVerse}`;

  return { reference: refLabel, text, translation: 'BSB' };
}

// GET /api/verses/lookup?q=Ephesians+4:22-24&translation=bsb|web|kjv|asv|ylt|esv
router.get('/lookup', requireAuth, async (req, res) => {
  const rawQuery = String(req.query.q || '').trim().replace(/[–—−]/g, '-').replace(/\s+/g, ' ');
  const translation = String(req.query.translation || 'bsb').trim().toLowerCase();

  if (!rawQuery) {
    return res.status(400).json({ error: 'Please enter a Bible reference.' });
  }

  // Free modern public-domain Berean Standard Bible via bible.helloao.org
  if (translation === 'bsb') {
    try {
      const result = await fetchBsbPassage(rawQuery);
      return res.json(result);
    } catch (err) {
      return res.status(404).json({ error: err.message || 'Could not load BSB passage.' });
    }
  }

  // Optional live ESV lookup via Crossway API when ESV_API_KEY is configured
  if (translation === 'esv') {
    const esvKey = process.env.ESV_API_KEY;
    if (!esvKey) {
      return res.status(501).json({
        needsPaste: true,
        error: 'No ESV_API_KEY configured yet. Paste the ESV text below — or add a free key from api.esv.org in Railway.'
      });
    }

    try {
      const params = new URLSearchParams({
        q: rawQuery,
        'include-passage-references': 'false',
        'include-verse-numbers': 'false',
        'include-first-verse-numbers': 'false',
        'include-footnotes': 'false',
        'include-headings': 'false',
        'include-short-copyright': 'false'
      });
      const response = await fetch(`https://api.esv.org/v3/passage/text/?${params.toString()}`, {
        headers: { Authorization: `Token ${esvKey}` }
      });
      if (!response.ok) {
        return res.status(502).json({ error: 'Could not fetch from ESV API. Check your key or reference.' });
      }
      const data = await response.json();
      const text = (data.passages?.[0] || '').replace(/\s+/g, ' ').trim();
      if (!text) {
        return res.status(404).json({ error: 'Passage not found in ESV.' });
      }
      return res.json({
        reference: data.canonical || rawQuery,
        text,
        translation: 'ESV'
      });
    } catch {
      return res.status(502).json({ error: 'Failed to reach ESV API.' });
    }
  }

  // Copyrighted translations without a free open API
  if (translation === 'nkjv' || translation === 'nasb') {
    return res.status(501).json({
      needsPaste: true,
      error: `${translation.toUpperCase()} requires a publisher license for auto-fetch. Paste the text directly from Blue Letter Bible or Bible Gateway.`
    });
  }

  // Free public-domain lookup via bible-api.com (WEB, KJV, ASV, YLT)
  try {
    const allowed = ['web', 'kjv', 'asv', 'ylt'];
    const apiTrans = allowed.includes(translation) ? translation : 'web';
    const response = await fetch(
      `https://bible-api.com/${encodeURIComponent(rawQuery)}?translation=${apiTrans}`
    );
    if (!response.ok) {
      return res.status(404).json({ error: 'Passage not found. Try e.g. "Ephesians 4:22-24".' });
    }
    const data = await response.json();
    const text = (data.text || '').replace(/\s+/g, ' ').trim();
    if (!text) {
      return res.status(404).json({ error: 'No verse text returned for that reference.' });
    }
    return res.json({
      reference: data.reference || rawQuery,
      text,
      translation: apiTrans.toUpperCase()
    });
  } catch {
    return res.status(502).json({ error: 'Could not reach bible-api.com.' });
  }
});

// GET /api/verses/active — returns active Group verse and the user's Personal verse (if set)
router.get('/active', requireAuth, resolveGroupContext, async (req, res) => {
  try {
    const [groupRes, personalRes] = await Promise.all([
      req.groupId
        ? pool.query(
            `SELECT id, reference, text, translation, week_start_date, owner_user_id, group_id, is_active
             FROM verses
             WHERE owner_user_id IS NULL AND group_id = $1 AND is_active = TRUE
             ORDER BY id DESC
             LIMIT 1`,
            [req.groupId]
          )
        : Promise.resolve({ rows: [] }),
      pool.query(
        `SELECT id, reference, text, translation, week_start_date, owner_user_id, is_active
         FROM verses
         WHERE owner_user_id = $1 AND is_active = TRUE
         ORDER BY id DESC
         LIMIT 1`,
        [req.userId]
      )
    ]);

    const groupVerse = groupRes.rows[0] || null;
    const personalVerse = personalRes.rows[0] || null;

    res.json({
      verse: groupVerse || personalVerse,
      groupVerse,
      personalVerse
    });
  } catch {
    res.status(500).json({ error: 'Failed to load active verse' });
  }
});

// GET /api/verses/history?scope=group|personal
router.get('/history', requireAuth, resolveGroupContext, async (req, res) => {
  const scope = req.query.scope === 'personal' ? 'personal' : 'group';
  if (scope === 'group' && !req.groupId) {
    return res.json({ verses: [] });
  }
  try {
    const { rows } =
      scope === 'personal'
        ? await pool.query(
            `SELECT id, reference, text, translation, week_start_date, owner_user_id, is_active
             FROM verses
             WHERE owner_user_id = $1
             ORDER BY is_active DESC, id DESC
             LIMIT 30`,
            [req.userId]
          )
        : await pool.query(
            `SELECT id, reference, text, translation, week_start_date, owner_user_id, group_id, is_active
             FROM verses
             WHERE owner_user_id IS NULL AND group_id = $1
             ORDER BY is_active DESC, id DESC
             LIMIT 30`,
            [req.groupId]
          );
    res.json({ verses: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load verse history' });
  }
});

// PATCH /api/verses/:id — edit an existing verse in place (keeps everyone's progress intact!)
router.patch('/:id', requireAuth, resolveGroupContext, async (req, res) => {
  const verseId = Number(req.params.id);
  if (!Number.isInteger(verseId) || verseId <= 0) {
    return res.status(400).json({ error: 'Invalid verse ID' });
  }

  const reference = String(req.body?.reference || '').trim();
  const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim();
  const translation = String(req.body?.translation || '').trim().toUpperCase();

  if (!reference || !text) {
    return res.status(400).json({ error: 'Reference and text are required.' });
  }

  try {
    const existing = await pool.query('SELECT owner_user_id, group_id FROM verses WHERE id = $1', [verseId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Verse not found' });
    }
    const isPersonal = existing.rows[0].owner_user_id !== null;
    if (isPersonal && existing.rows[0].owner_user_id !== req.userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    if (!isPersonal && (!req.isGroupAdmin || existing.rows[0].group_id !== req.groupId)) {
      return res.status(403).json({ error: 'Only the group admin can edit the group verse.' });
    }

    const { rows } = await pool.query(
      `UPDATE verses
       SET reference = $1, text = $2, translation = COALESCE(NULLIF($3, ''), translation)
       WHERE id = $4
       RETURNING id, reference, text, translation, week_start_date, owner_user_id, is_active`,
      [reference, text, translation, verseId]
    );
    res.json({ verse: rows[0] });
  } catch {
    res.status(500).json({ error: 'Failed to update verse' });
  }
});

// PATCH /api/verses/:id/activate — re-activate a past verse (Admin for group, owner for personal)
router.patch('/:id/activate', requireAuth, resolveGroupContext, async (req, res) => {
  const verseId = Number(req.params.id);
  const client = await pool.connect();
  try {
    const existing = await client.query('SELECT * FROM verses WHERE id = $1', [verseId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Verse not found' });
    }
    const verse = existing.rows[0];
    const isPersonal = verse.owner_user_id !== null;

    if (isPersonal && verse.owner_user_id !== req.userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    if (!isPersonal && (!req.isGroupAdmin || verse.group_id !== req.groupId)) {
      return res.status(403).json({ error: 'Only the group admin can activate a group verse.' });
    }

    await client.query('BEGIN');
    if (isPersonal) {
      await client.query(
        'UPDATE verses SET is_active = FALSE WHERE owner_user_id = $1 AND is_active = TRUE',
        [req.userId]
      );
    } else {
      await client.query(
        'UPDATE verses SET is_active = FALSE WHERE owner_user_id IS NULL AND group_id = $1 AND is_active = TRUE',
        [req.groupId]
      );
    }
    const { rows } = await client.query(
      'UPDATE verses SET is_active = TRUE, week_start_date = CURRENT_DATE WHERE id = $1 RETURNING *',
      [verseId]
    );
    await client.query('COMMIT');
    res.json({ verse: rows[0] });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Failed to activate verse' });
  } finally {
    client.release();
  }
});

// DELETE /api/verses/personal — clear the current user's personal verse
router.delete('/personal', requireAuth, async (req, res) => {
  try {
    await pool.query(
      'UPDATE verses SET is_active = FALSE WHERE owner_user_id = $1 AND is_active = TRUE',
      [req.userId]
    );
    res.json({ cleared: true });
  } catch {
    res.status(500).json({ error: 'Failed to clear personal verse' });
  }
});

// DELETE /api/verses/:id — permanently remove a verse (Admin for group, owner for personal)
router.delete('/:id', requireAuth, resolveGroupContext, async (req, res) => {
  const verseId = Number(req.params.id);
  if (!Number.isInteger(verseId) || verseId <= 0) {
    return res.status(400).json({ error: 'Invalid verse ID' });
  }
  try {
    const existing = await pool.query('SELECT owner_user_id, group_id FROM verses WHERE id = $1', [verseId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Verse not found' });
    }
    const isPersonal = existing.rows[0].owner_user_id !== null;
    if (isPersonal && existing.rows[0].owner_user_id !== req.userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    if (!isPersonal && (!req.isGroupAdmin || existing.rows[0].group_id !== req.groupId)) {
      return res.status(403).json({ error: 'Only the group admin can delete a group verse.' });
    }
    await pool.query('DELETE FROM verses WHERE id = $1', [verseId]);
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete verse' });
  }
});

// GET /api/verses/quick?scope=group|personal
router.get('/quick', requireAuth, resolveGroupContext, async (req, res) => {
  const scope = req.query.scope === 'personal' ? 'personal' : 'group';
  if (scope === 'group' && !req.groupId) {
    return res.json({ items: [] });
  }
  try {
    const { rows } =
      scope === 'personal'
        ? await pool.query(
            'SELECT id, reference FROM quick_verses WHERE owner_user_id = $1 ORDER BY id ASC',
            [req.userId]
          )
        : await pool.query(
            'SELECT id, reference FROM quick_verses WHERE owner_user_id IS NULL AND group_id = $1 ORDER BY id ASC',
            [req.groupId]
          );
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load quick-pick verses' });
  }
});

// POST /api/verses/quick — add a quick-pick chip
router.post('/quick', requireAuth, resolveGroupContext, async (req, res) => {
  const reference = String(req.body?.reference || '').trim().replace(/[–—−]/g, '-').replace(/\s+/g, ' ');
  const scope = req.body?.scope === 'personal' ? 'personal' : 'group';

  if (!reference || reference.length > 60) {
    return res.status(400).json({ error: 'Enter a valid reference.' });
  }
  if (scope === 'group' && (!req.groupId || !req.isGroupAdmin)) {
    return res.status(403).json({ error: 'Only the group admin can edit group quick-picks.' });
  }

  try {
    const { rows } = await pool.query(
      'INSERT INTO quick_verses (reference, owner_user_id, group_id) VALUES ($1, $2, $3) RETURNING id, reference',
      [reference, scope === 'personal' ? req.userId : null, scope === 'personal' ? null : req.groupId]
    );
    res.status(201).json({ item: rows[0] });
  } catch {
    res.status(500).json({ error: 'Failed to add quick-pick verse' });
  }
});

// DELETE /api/verses/quick/:id — remove a quick-pick chip
router.delete('/quick/:id', requireAuth, resolveGroupContext, async (req, res) => {
  const chipId = Number(req.params.id);
  try {
    const existing = await pool.query('SELECT owner_user_id, group_id FROM quick_verses WHERE id = $1', [chipId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Quick-pick not found' });
    }
    const isPersonal = existing.rows[0].owner_user_id !== null;
    if (isPersonal && existing.rows[0].owner_user_id !== req.userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    if (!isPersonal && (!req.isGroupAdmin || existing.rows[0].group_id !== req.groupId)) {
      return res.status(403).json({ error: 'Only the group admin can remove group quick-picks.' });
    }
    await pool.query('DELETE FROM quick_verses WHERE id = $1', [chipId]);
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to remove quick-pick verse' });
  }
});

// POST /api/verses — set Group verse (group admin only) or Personal verse (any member)
router.post('/', requireAuth, resolveGroupContext, async (req, res) => {
  const reference = String(req.body?.reference || '').trim();
  const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim();
  const translation = String(req.body?.translation || 'WEB').trim().toUpperCase();
  const scope = req.body?.scope === 'personal' ? 'personal' : 'group';

  if (!reference || !text) {
    return res.status(400).json({ error: 'Reference and text are required.' });
  }

  if (scope === 'group') {
    if (!req.groupId) {
      return res.status(403).json({ error: 'Join or create a group first.' });
    }
    if (!req.isGroupAdmin) {
      return res.status(403).json({
        error: 'Only the group admin can assign the Group Verse. Switch to "My Verse" to set your own.'
      });
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (scope === 'personal') {
      await client.query(
        'UPDATE verses SET is_active = FALSE WHERE owner_user_id = $1 AND is_active = TRUE',
        [req.userId]
      );
      const { rows } = await client.query(
        `INSERT INTO verses (reference, text, translation, week_start_date, owner_user_id, is_active)
         VALUES ($1, $2, $3, CURRENT_DATE, $4, TRUE)
         RETURNING id, reference, text, translation, week_start_date, owner_user_id, is_active`,
        [reference, text, translation, req.userId]
      );
      await client.query('COMMIT');
      return res.status(201).json({ verse: rows[0], scope: 'personal' });
    }

    // Group scope (group admin only)
    await client.query(
      'UPDATE verses SET is_active = FALSE WHERE owner_user_id IS NULL AND group_id = $1 AND is_active = TRUE',
      [req.groupId]
    );
    const { rows } = await client.query(
      `INSERT INTO verses (reference, text, translation, week_start_date, owner_user_id, group_id, is_active)
       VALUES ($1, $2, $3, CURRENT_DATE, NULL, $4, TRUE)
       RETURNING id, reference, text, translation, week_start_date, owner_user_id, group_id, is_active`,
      [reference, text, translation, req.groupId]
    );
    await client.query('COMMIT');
    res.status(201).json({ verse: rows[0], scope: 'group' });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Failed to save verse' });
  } finally {
    client.release();
  }
});

// --- Verse Insights ("Spiritual Protein") ---

async function canAccessVerse(verseId, req) {
  const { rows } = await pool.query('SELECT id, owner_user_id, group_id FROM verses WHERE id = $1', [
    verseId
  ]);
  if (rows.length === 0) return { ok: false, status: 404, error: 'Verse not found' };
  const v = rows[0];
  if (v.owner_user_id !== null) {
    if (v.owner_user_id !== req.userId) return { ok: false, status: 403, error: 'Not authorized' };
    return { ok: true, verse: v, isPersonal: true };
  }
  if (!req.groupId || v.group_id !== req.groupId) {
    return { ok: false, status: 403, error: 'Not a member of this verse’s group' };
  }
  return { ok: true, verse: v, isPersonal: false };
}

// GET /api/verses/:id/insights
router.get('/:id/insights', requireAuth, resolveGroupContext, async (req, res) => {
  const verseId = Number(req.params.id);
  if (!Number.isInteger(verseId) || verseId <= 0) {
    return res.status(400).json({ error: 'Invalid verse ID' });
  }
  try {
    const access = await canAccessVerse(verseId, req);
    if (!access.ok) return res.status(access.status).json({ error: access.error });

    const { rows } = await pool.query(
      `SELECT vi.id, vi.verse_id, vi.user_id, u.name AS author_name, vi.content, vi.is_pinned, vi.created_at
       FROM verse_insights vi
       JOIN users u ON u.id = vi.user_id
       WHERE vi.verse_id = $1
       ORDER BY vi.is_pinned DESC, vi.created_at ASC`,
      [verseId]
    );
    res.json({ insights: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load verse insights' });
  }
});

// POST /api/verses/:id/insights
router.post('/:id/insights', requireAuth, resolveGroupContext, async (req, res) => {
  const verseId = Number(req.params.id);
  const content = String(req.body?.content || '').trim();
  const wantPin = Boolean(req.body?.is_pinned);

  if (!Number.isInteger(verseId) || verseId <= 0) {
    return res.status(400).json({ error: 'Invalid verse ID' });
  }
  if (!content || content.length > 2000) {
    return res.status(400).json({ error: 'Insight must be 1–2000 characters.' });
  }

  try {
    const access = await canAccessVerse(verseId, req);
    if (!access.ok) return res.status(access.status).json({ error: access.error });

    const canPin = access.isPersonal || req.isGroupAdmin;
    const isPinned = wantPin && canPin;

    const { rows } = await pool.query(
      `INSERT INTO verse_insights (verse_id, user_id, content, is_pinned)
       VALUES ($1, $2, $3, $4)
       RETURNING id, verse_id, user_id, content, is_pinned, created_at`,
      [verseId, req.userId, content, isPinned]
    );
    res.status(201).json({ insight: { ...rows[0], author_name: req.userName } });
  } catch {
    res.status(500).json({ error: 'Failed to post insight' });
  }
});

// PATCH /api/verses/insights/:insightId
router.patch('/insights/:insightId', requireAuth, resolveGroupContext, async (req, res) => {
  const insightId = Number(req.params.insightId);
  const { is_pinned, content } = req.body || {};
  if (!Number.isInteger(insightId) || insightId <= 0) {
    return res.status(400).json({ error: 'Invalid insight ID' });
  }

  try {
    const existing = await pool.query(
      `SELECT vi.id, vi.user_id, vi.verse_id, v.owner_user_id, v.group_id
       FROM verse_insights vi
       JOIN verses v ON v.id = vi.verse_id
       WHERE vi.id = $1`,
      [insightId]
    );
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Insight not found' });
    const row = existing.rows[0];
    const isPersonal = row.owner_user_id !== null;
    if (!isPersonal && (!req.groupId || row.group_id !== req.groupId)) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    if (isPersonal && row.owner_user_id !== req.userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    const updates = [];
    const params = [];

    if (typeof is_pinned === 'boolean') {
      if (!isPersonal && !req.isGroupAdmin) {
        return res.status(403).json({ error: 'Only the group admin can pin insights.' });
      }
      params.push(is_pinned);
      updates.push(`is_pinned = $${params.length}`);
    }
    if (typeof content === 'string' && content.trim()) {
      if (row.user_id !== req.userId) {
        return res.status(403).json({ error: 'You can only edit your own insight.' });
      }
      params.push(content.trim().slice(0, 2000));
      updates.push(`content = $${params.length}`);
    }

    if (updates.length === 0) return res.status(400).json({ error: 'No valid fields to update.' });

    params.push(insightId);
    const { rows } = await pool.query(
      `UPDATE verse_insights SET ${updates.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, verse_id, user_id, content, is_pinned, created_at`,
      params
    );
    const userRes = await pool.query('SELECT name FROM users WHERE id = $1', [rows[0].user_id]);
    res.json({ insight: { ...rows[0], author_name: userRes.rows[0]?.name || 'Member' } });
  } catch {
    res.status(500).json({ error: 'Failed to update insight' });
  }
});

// DELETE /api/verses/insights/:insightId
router.delete('/insights/:insightId', requireAuth, resolveGroupContext, async (req, res) => {
  const insightId = Number(req.params.insightId);
  if (!Number.isInteger(insightId) || insightId <= 0) {
    return res.status(400).json({ error: 'Invalid insight ID' });
  }
  try {
    const existing = await pool.query(
      `SELECT vi.user_id, v.owner_user_id, v.group_id
       FROM verse_insights vi
       JOIN verses v ON v.id = vi.verse_id
       WHERE vi.id = $1`,
      [insightId]
    );
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Insight not found' });
    const row = existing.rows[0];
    const canDelete =
      row.user_id === req.userId ||
      (row.owner_user_id === null && req.isGroupAdmin && row.group_id === req.groupId);
    if (!canDelete) return res.status(403).json({ error: 'Not authorized' });

    await pool.query('DELETE FROM verse_insights WHERE id = $1', [insightId]);
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete insight' });
  }
});

export default router;
