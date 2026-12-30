import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { PLAN_SCHEDULE, TOTAL_WEEK_REPS, toFirstLetterHints } from '../lib/schedule.js';

export default function MemorizeTab({
  user,
  isGroupAdmin,
  currentDay,
  onSelectDay,
  onVerseChange,
  showToast
}) {
  const isAdmin = typeof isGroupAdmin === 'boolean' ? isGroupAdmin : Boolean(user?.is_admin);
  const [verseScope, setVerseScope] = useState('group'); // 'group' | 'personal'
  const [groupVerse, setGroupVerse] = useState(null);
  const [personalVerse, setPersonalVerse] = useState(null);
  const [quickItems, setQuickItems] = useState([]);
  const [editingChips, setEditingChips] = useState(false);
  const [newChipRef, setNewChipRef] = useState('');
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [progress, setProgress] = useState({}); // { day_number: completed_count }
  const [query, setQuery] = useState('');
  const [translation, setTranslation] = useState('bsb');
  const [loadingVerse, setLoadingVerse] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [mode, setMode] = useState('full'); // 'full' | 'first-letter' | 'hidden'
  const [peeking, setPeeking] = useState(false);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteRef, setPasteRef] = useState('');
  const [pasteTrans, setPasteTrans] = useState('ESV');
  const [pasteText, setPasteText] = useState('');
  const [pasteNote, setPasteNote] = useState('');
  const [editingVerseId, setEditingVerseId] = useState(null);
  const [insights, setInsights] = useState([]);
  const [showInsights, setShowInsights] = useState(true);
  const [insightDraft, setInsightDraft] = useState('');
  const [pinNewInsight, setPinNewInsight] = useState(false);
  const [postingInsight, setPostingInsight] = useState(false);

  function cleanCopiedVerseText(raw) {
    return String(raw || '')
      // Remove Blue Letter Bible UI copy junk like "Tools Unchecked Copy Box Eph 4:21"
      .replace(/Tools\s+Unchecked\s+Copy\s+Box\s+(?:[1-3]\s*)?[A-Za-z]+\.?\s+\d+:\d+/gi, ' ')
      .replace(/Tools\s+Checked\s+Copy\s+Box\s+(?:[1-3]\s*)?[A-Za-z]+\.?\s+\d+:\d+/gi, ' ')
      // Remove [fn] footnote markers
      .replace(/\[fn\]/gi, '')
      // Collapse extra whitespace
      .replace(/\s+/g, ' ')
      .trim();
  }

  const activeVerse = verseScope === 'personal' ? personalVerse : groupVerse;

  async function loadProgressForVerse(verseObj) {
    if (!verseObj?.id) {
      setProgress({});
      return;
    }
    try {
      const progData = await apiFetch(`/api/progress?verseId=${verseObj.id}`);
      const map = {};
      for (const row of progData.progress || []) {
        map[row.day_number] = row.completed_count;
      }
      setProgress(map);
    } catch {
      setProgress({});
    }
  }

  async function loadVerses() {
    try {
      const data = await apiFetch('/api/verses/active');
      const gVerse = data.groupVerse || data.verse || null;
      const pVerse = data.personalVerse || null;
      setGroupVerse(gVerse);
      setPersonalVerse(pVerse);
      onVerseChange?.(gVerse || pVerse);
      const selected = verseScope === 'personal' ? pVerse : gVerse;
      await loadProgressForVerse(selected);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function loadQuickAndHistory(scope = verseScope) {
    try {
      const [qData, hData] = await Promise.all([
        apiFetch(`/api/verses/quick?scope=${scope}`),
        apiFetch(`/api/verses/history?scope=${scope}`)
      ]);
      setQuickItems(qData.items || []);
      setHistory(hData.verses || []);
    } catch {
      // Keep current state if offline
    }
  }

  useEffect(() => {
    loadVerses();
  }, []);

  async function loadInsightsForVerse(verseObj) {
    if (!verseObj?.id) {
      setInsights([]);
      return;
    }
    try {
      const data = await apiFetch(`/api/verses/${verseObj.id}/insights`);
      setInsights(data.insights || []);
    } catch {
      setInsights([]);
    }
  }

  async function handlePostInsight(e) {
    e.preventDefault();
    const content = insightDraft.trim();
    if (!content || !activeVerse?.id) return;
    setPostingInsight(true);
    try {
      const { insight } = await apiFetch(`/api/verses/${activeVerse.id}/insights`, {
        method: 'POST',
        body: JSON.stringify({
          content,
          is_pinned: (isAdmin || verseScope === 'personal') ? pinNewInsight : false
        })
      });
      setInsightDraft('');
      setPinNewInsight(false);
      setInsights((prev) => {
        const next = [...prev, insight];
        return next.sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned));
      });
      showToast('Spiritual Protein shared');
    } catch (err) {
      showToast(err.message);
    } finally {
      setPostingInsight(false);
    }
  }

  async function handleTogglePinInsight(item) {
    try {
      const { insight } = await apiFetch(`/api/verses/insights/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_pinned: !item.is_pinned })
      });
      setInsights((prev) =>
        prev
          .map((i) => (i.id === item.id ? insight : i))
          .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned))
      );
      showToast(insight.is_pinned ? 'Pinned to top' : 'Unpinned');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleDeleteInsight(item) {
    try {
      await apiFetch(`/api/verses/insights/${item.id}`, { method: 'DELETE' });
      setInsights((prev) => prev.filter((i) => i.id !== item.id));
      showToast('Insight removed');
    } catch (err) {
      showToast(err.message);
    }
  }

  useEffect(() => {
    setPeeking(false);
    setSearchError('');
    setEditingChips(false);
    loadProgressForVerse(activeVerse);
    loadInsightsForVerse(activeVerse);
    loadQuickAndHistory(verseScope);
  }, [verseScope, groupVerse?.id, personalVerse?.id]);

  function openPasteModal(prefillRef = '', prefillTrans = translation, note = '') {
    setEditingVerseId(null);
    setPasteRef(prefillRef.trim());
    setPasteTrans(prefillTrans.toUpperCase());
    setPasteText('');
    setPasteNote(note);
    setShowPasteModal(true);
  }

  function openEditActiveVerse() {
    if (!activeVerse) return;
    setEditingVerseId(activeVerse.id);
    setPasteRef(activeVerse.reference);
    setPasteTrans(activeVerse.translation || 'WEB');
    setPasteText(activeVerse.text);
    setPasteNote('Edit the verse text below — member check-in progress will be kept intact.');
    setShowPasteModal(true);
  }

  async function saveVerseObject(reference, text, transLabel) {
    const cleanedText = text.replace(/\s+/g, ' ').trim();
    const saved = await apiFetch('/api/verses', {
      method: 'POST',
      body: JSON.stringify({
        reference: reference.trim(),
        text: cleanedText,
        translation: (transLabel || 'ESV').toUpperCase(),
        scope: verseScope
      })
    });

    if (verseScope === 'personal') {
      setPersonalVerse(saved.verse);
      showToast(`My Verse set to ${saved.verse.reference}`);
    } else {
      setGroupVerse(saved.verse);
      onVerseChange?.(saved.verse);
      showToast(`Group verse assigned: ${saved.verse.reference}`);
    }

    setProgress({});
    setPeeking(false);
    setQuery('');
  }

  async function searchAndSetVerse(refText) {
    // Normalize en-dashes / em-dashes / minus signs so pasted refs like "Ephesians 4:22–24" work cleanly
    const cleanRef = refText.trim().replace(/[–—−]/g, '-').replace(/\s+/g, ' ');
    if (!cleanRef) return;

    // NKJV and NASB don't have free open APIs — open quick paste modal pre-filled
    if (translation === 'nkjv' || translation === 'nasb') {
      openPasteModal(
        cleanRef,
        translation.toUpperCase(),
        `${translation.toUpperCase()} isn't available via a free open API. Paste the passage from Blue Letter Bible or Bible Gateway below.`
      );
      return;
    }

    setLoadingVerse(true);
    setSearchError('');

    try {
      const params = new URLSearchParams({ q: cleanRef, translation });
      const data = await apiFetch(`/api/verses/lookup?${params.toString()}`);
      await saveVerseObject(data.reference || cleanRef, data.text, data.translation || translation);
    } catch (err) {
      if (err.status === 501) {
        openPasteModal(cleanRef, translation.toUpperCase(), err.message);
      } else {
        setSearchError(err.message || 'Could not look up that passage.');
      }
    } finally {
      setLoadingVerse(false);
    }
  }

  async function handlePasteSubmit(e) {
    e.preventDefault();
    if (!pasteRef.trim() || !pasteText.trim()) return;
    setLoadingVerse(true);
    try {
      const cleaned = cleanCopiedVerseText(pasteText);
      if (editingVerseId) {
        const { verse: updated } = await apiFetch(`/api/verses/${editingVerseId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            reference: pasteRef.trim(),
            text: cleaned,
            translation: (pasteTrans || 'WEB').toUpperCase()
          })
        });
        if (verseScope === 'personal') {
          setPersonalVerse(updated);
        } else {
          setGroupVerse(updated);
          onVerseChange?.(updated);
        }
        setHistory((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
        showToast('Verse updated');
      } else {
        await saveVerseObject(pasteRef, cleaned, pasteTrans);
      }
      setShowPasteModal(false);
      setEditingVerseId(null);
    } catch (err) {
      setPasteNote(err.message);
    } finally {
      setLoadingVerse(false);
    }
  }

  async function handleAddChip(e) {
    e.preventDefault();
    const ref = newChipRef.trim();
    if (!ref) return;
    try {
      const { item } = await apiFetch('/api/verses/quick', {
        method: 'POST',
        body: JSON.stringify({ reference: ref, scope: verseScope })
      });
      setQuickItems((prev) => [...prev, item]);
      setNewChipRef('');
      showToast(`Added ${item.reference}`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleRemoveChip(chip) {
    try {
      await apiFetch(`/api/verses/quick/${chip.id}`, { method: 'DELETE' });
      setQuickItems((prev) => prev.filter((item) => item.id !== chip.id));
      showToast(`Removed ${chip.reference}`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleActivateHistory(item) {
    try {
      const { verse } = await apiFetch(`/api/verses/${item.id}/activate`, {
        method: 'PATCH'
      });
      if (verseScope === 'personal') {
        setPersonalVerse(verse);
      } else {
        setGroupVerse(verse);
        onVerseChange?.(verse);
      }
      loadQuickAndHistory(verseScope);
      showToast(`Activated ${verse.reference}`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleDeleteVerse(item) {
    try {
      await apiFetch(`/api/verses/${item.id}`, { method: 'DELETE' });
      if (verseScope === 'personal' && personalVerse?.id === item.id) {
        setPersonalVerse(null);
      }
      if (verseScope === 'group' && groupVerse?.id === item.id) {
        setGroupVerse(null);
        onVerseChange?.(null);
      }
      setHistory((prev) => prev.filter((v) => v.id !== item.id));
      showToast(`Deleted ${item.reference}`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleClearPersonal() {
    try {
      await apiFetch('/api/verses/personal', { method: 'DELETE' });
      setPersonalVerse(null);
      setProgress({});
      showToast('Personal verse cleared');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function toggleRep(day, repIndex) {
    if (!activeVerse) return;
    const currentCount = progress[day] || 0;
    const nextCount = repIndex < currentCount ? repIndex : repIndex + 1;

    setProgress((prev) => ({ ...prev, [day]: nextCount }));
    try {
      await apiFetch('/api/progress', {
        method: 'PUT',
        body: JSON.stringify({
          verse_id: activeVerse.id,
          day_number: day,
          completed_count: nextCount
        })
      });
      const plan = PLAN_SCHEDULE.find((p) => p.day === day);
      if (plan && nextCount === plan.reps && nextCount > currentCount) {
        showToast(`Day ${day} complete!`);
      }
    } catch (err) {
      showToast(err.message);
      loadProgressForVerse(activeVerse);
    }
  }

  async function handleReset() {
    if (!activeVerse) return;
    try {
      await apiFetch(`/api/progress/${activeVerse.id}`, { method: 'DELETE' });
      setProgress({});
      onSelectDay(1);
      showToast('Tracker reset for this verse');
    } catch (err) {
      showToast(err.message);
    }
  }

  const canEditCurrentScope = verseScope === 'personal' || isAdmin;

  const completedTotal = PLAN_SCHEDULE.reduce(
    (sum, item) => sum + Math.min(item.reps, progress[item.day] || 0),
    0
  );
  const progressPct = Math.round((completedTotal / TOTAL_WEEK_REPS) * 100);

  return (
    <div className="h-full overflow-y-auto px-4 py-3.5 pb-6 space-y-3.5 scrollbar-thin">
      {/* Group vs Personal Verse Switcher */}
      <div className="grid grid-cols-2 gap-1 bg-[#141210] p-1 rounded-xl border border-white/20">
        <button
          type="button"
          onClick={() => setVerseScope('group')}
          className={`py-1.5 rounded-lg text-xs font-semibold transition ${
            verseScope === 'group'
              ? 'bg-[#D4943A]/28 text-[#F0C276] border border-[#E8B86D]/45'
              : 'text-[#B2A699]'
          }`}
        >
          Group Verse
        </button>
        <button
          type="button"
          onClick={() => setVerseScope('personal')}
          className={`py-1.5 rounded-lg text-xs font-semibold transition ${
            verseScope === 'personal'
              ? 'bg-[#D4943A]/28 text-[#F0C276] border border-[#E8B86D]/45'
              : 'text-[#B2A699]'
          }`}
        >
          My Verse
        </button>
      </div>

      {/* Search & Set Verse (Admin for Group, Everyone for Personal) */}
      {canEditCurrentScope && (
        <div className="bg-[#24201C] border border-white/20 rounded-2xl p-4 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
              {verseScope === 'personal'
                ? 'Choose Your Personal Verse'
                : 'Assign Group Verse of the Week'}
            </span>
            <div className="flex items-center gap-2">
              {verseScope === 'group' && isAdmin && (
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#F0C276] bg-[#D4943A]/15 border border-[#E8B86D]/45 px-1.5 py-0.5 rounded-full">
                  Admin
                </span>
              )}
              <button
                type="button"
                onClick={() => openPasteModal(query, translation.toUpperCase(), '')}
                className="text-[11px] font-medium text-[#F0C276] hover:underline"
              >
                + Paste
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              searchAndSetVerse(query);
            }}
            className="flex gap-2 mt-2.5"
          >
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search e.g. Proverbs 27:17"
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
            />
            <select
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              className="px-2 py-2 rounded-xl bg-[#141210] border border-white/20 text-xs font-semibold text-[#F0C276] focus:outline-none"
            >
              <option value="bsb">BSB</option>
              <option value="web">WEB</option>
              <option value="kjv">KJV</option>
              <option value="asv">ASV</option>
              <option value="ylt">YLT</option>
              <option value="esv">ESV</option>
              <option value="nkjv">NKJV</option>
              <option value="nasb">NASB</option>
            </select>
            <button
              type="submit"
              disabled={loadingVerse}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029] active:scale-95 transition disabled:opacity-60"
            >
              {loadingVerse ? '...' : verseScope === 'group' ? 'Assign' : 'Set'}
            </button>
          </form>

          <div className="mt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {quickItems.map((chip) => (
                <div
                  key={chip.id}
                  className={`inline-flex items-center rounded-full border transition ${
                    editingChips
                      ? 'bg-[#D4943A]/10 border-[#E8B86D]/50 text-[#F0C276]'
                      : 'bg-[#2E2822] border-white/20 text-[#CCC1B5] hover:border-[#D8A256]/40 hover:text-[#F0C276]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!editingChips) {
                        setQuery(chip.reference);
                        searchAndSetVerse(chip.reference);
                      }
                    }}
                    className={`text-[11px] py-1 ${editingChips ? 'pl-2.5 pr-1 cursor-default' : 'px-2.5'}`}
                  >
                    {chip.reference}
                  </button>
                  {editingChips && (
                    <button
                      type="button"
                      onClick={() => handleRemoveChip(chip)}
                      aria-label={`Remove ${chip.reference}`}
                      className="pr-2 pl-0.5 text-[#E07A6A] hover:text-red-300 text-xs leading-none"
                    >
                      &times;
                    </button>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={() => setEditingChips((v) => !v)}
                className="text-[11px] px-2 py-1 rounded-full text-[#9E9386] hover:text-[#F0C276] transition"
              >
                {editingChips ? 'Done' : 'Edit'}
              </button>
            </div>

            {editingChips && (
              <form onSubmit={handleAddChip} className="flex gap-1.5 mt-2">
                <input
                  type="text"
                  value={newChipRef}
                  onChange={(e) => setNewChipRef(e.target.value)}
                  placeholder="Add quick-pick (e.g. Colossians 3:17)"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#141210] border border-white/20 text-xs text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#D4943A]/28 border border-[#E8B86D]/50 text-[#F0C276]"
                >
                  + Add
                </button>
              </form>
            )}
          </div>

          {searchError && (
            <p className="text-xs text-[#E07A6A] mt-2">{searchError}</p>
          )}
        </div>
      )}

      {/* Verse Active Recall Card */}
      {activeVerse ? (
        <>
          <div className="bg-gradient-to-b from-[#2C251E] to-[#211C17] border border-[#E8B86D]/40 rounded-2xl p-4 shadow-xl">
            <div className="flex items-start justify-between mb-3 gap-2">
              <div>
                <h2 className="font-display text-3xl font-semibold text-[#F0C276] leading-tight">
                  {activeVerse.reference}
                </h2>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[11px] uppercase tracking-widest text-[#9E9386] font-semibold">
                    {activeVerse.translation}
                  </span>
                  <span className="text-[10px] text-[#CCC1B5] bg-white/5 px-2 py-0.5 rounded-full">
                    {verseScope === 'personal' ? 'Personal Verse' : 'Weekly Group Verse'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canEditCurrentScope && (
                  <button
                    type="button"
                    onClick={openEditActiveVerse}
                    className="text-[11px] font-medium text-[#F0C276] hover:underline transition"
                  >
                    Edit
                  </button>
                )}
                {verseScope === 'personal' && (
                  <button
                    type="button"
                    onClick={handleClearPersonal}
                    className="text-[11px] text-[#9E9386] hover:text-[#E07A6A] transition"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 bg-[#141210] p-1 rounded-xl border border-white/20 mb-4">
              {[
                { id: 'full', label: 'Full' },
                { id: 'first-letter', label: 'First Letter' },
                { id: 'hidden', label: 'Hide All' }
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMode(item.id);
                    setPeeking(false);
                  }}
                  className={`py-1.5 rounded-lg text-xs font-medium transition ${
                    mode === item.id
                      ? 'bg-[#D4943A]/28 text-[#F0C276] border border-[#E8B86D]/50 font-semibold'
                      : 'text-[#CCC1B5]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="relative min-h-[112px] flex items-center">
              <p
                className={`font-serif-verse w-full transition duration-200 ${
                  mode === 'first-letter'
                    ? 'text-[19px] tracking-[0.08em] leading-loose text-[#E7DCCB]'
                    : 'text-[20px] leading-relaxed text-[#F8F3EC]'
                } ${
                  mode === 'hidden' && !peeking ? 'blur-md opacity-15 select-none pointer-events-none' : ''
                }`}
              >
                {mode === 'first-letter' ? toFirstLetterHints(activeVerse.text) : activeVerse.text}
              </p>

              {mode === 'hidden' && !peeking && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-center">
                  <p className="font-display italic text-xl text-[#CCC1B5]">
                    Recite from cold memory
                  </p>
                  <button
                    type="button"
                    onClick={() => setPeeking(true)}
                    className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[#D4943A]/28 border border-[#D8A256]/40 text-[#F0C276]"
                  >
                    Tap to Peek
                  </button>
                </div>
              )}
            </div>

            {mode === 'hidden' && peeking && (
              <button
                type="button"
                onClick={() => setPeeking(false)}
                className="mt-3 text-xs text-[#F0C276] underline underline-offset-4 block mx-auto"
              >
                Hide again
              </button>
            )}
          </div>

          {/* Spiritual Protein · Verse Insights */}
          <div className="bg-[#24201C] border border-white/20 rounded-2xl p-4 shadow-lg">
            <button
              type="button"
              onClick={() => setShowInsights((v) => !v)}
              className="w-full flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
                  Spiritual Protein · Verse Insights
                </span>
                {insights.length > 0 && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#D4943A]/20 text-[#F0C276]">
                    {insights.length}
                  </span>
                )}
              </div>
              <span className="text-xs text-[#9E9386]">{showInsights ? 'Hide' : 'Show'}</span>
            </button>

            {showInsights && (
              <div className="mt-3 space-y-2.5">
                {insights.length === 0 ? (
                  <p className="text-xs text-[#9E9386]">
                    No insights yet for {activeVerse.reference}. Share a takeaway or devotional thought below.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto scrollbar-thin">
                    {insights.map((item) => {
                      const canPin = isAdmin || verseScope === 'personal';
                      const canDelete = item.user_id === user?.id || (verseScope === 'group' && isAdmin);
                      return (
                        <div
                          key={item.id}
                          className={`p-3 rounded-xl border ${
                            item.is_pinned
                              ? 'bg-[#D4943A]/10 border-[#D8A256]/40'
                              : 'bg-[#141210] border-white/10'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-[#F0C276]">
                                {item.user_id === user?.id ? 'You' : item.author_name}
                              </span>
                              {item.is_pinned && (
                                <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#D4943A]/25 text-[#F0C276]">
                                  Pinned
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-[#9E9386]">
                              <span>
                                {new Date(item.created_at).toLocaleDateString(undefined, {
                                  month: 'short',
                                  day: 'numeric'
                                })}
                              </span>
                              {canPin && (
                                <button
                                  type="button"
                                  onClick={() => handleTogglePinInsight(item)}
                                  className={`hover:text-[#F0C276] ${item.is_pinned ? 'text-[#F0C276]' : ''}`}
                                  title={item.is_pinned ? 'Unpin' : 'Pin to top'}
                                >
                                  {item.is_pinned ? 'Unpin' : 'Pin'}
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteInsight(item)}
                                  className="hover:text-[#E07A6A]"
                                  title="Delete insight"
                                >
                                  &times;
                                </button>
                              )}
                              {item.user_id !== user?.id && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await apiFetch('/api/reports', {
                                        method: 'POST',
                                        body: JSON.stringify({ target_type: 'insight', target_id: item.id })
                                      });
                                      showToast('Reported for review');
                                    } catch (err) {
                                      showToast(err.message);
                                    }
                                  }}
                                  className="hover:text-[#E07A6A]"
                                  title="Report insight"
                                >
                                  Report
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs leading-relaxed text-[#F2ECE4] whitespace-pre-wrap break-words">
                            {item.content}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form onSubmit={handlePostInsight} className="space-y-2 pt-1">
                  <textarea
                    rows={2}
                    value={insightDraft}
                    onChange={(e) => setInsightDraft(e.target.value)}
                    placeholder={`Share Spiritual Protein on ${activeVerse.reference}...`}
                    maxLength={2000}
                    className="w-full px-3 py-2 rounded-xl bg-[#141210] border border-white/15 text-xs text-[#F2ECE4] placeholder-[#766C62] focus:outline-none focus:border-[#D8A256]/50 resize-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    {(isAdmin || verseScope === 'personal') ? (
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CCC1B5] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pinNewInsight}
                          onChange={(e) => setPinNewInsight(e.target.checked)}
                          className="accent-[#D4943A]"
                        />
                        Pin as Leader’s Note
                      </label>
                    ) : (
                      <span />
                    )}
                    <button
                      type="submit"
                      disabled={postingInsight || !insightDraft.trim()}
                      className="px-3.5 py-1.5 rounded-xl bg-gradient-to-br from-[#D4943A] to-[#B07322] text-[#14110E] text-xs font-semibold disabled:opacity-50"
                    >
                      {postingInsight ? 'Posting...' : 'Share Insight'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>

          {/* 7-Day Spaced Repetition Tracker */}
          <div className="bg-[#24201C] border border-white/20 rounded-2xl p-4 shadow-lg">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
                7-Day Spaced Repetition
              </span>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs text-[#9E9386] hover:text-[#F0C276] transition"
              >
                Reset
              </button>
            </div>

            <p className="text-xs text-[#CCC1B5] mb-3">
              {completedTotal} of {TOTAL_WEEK_REPS} repetitions completed
            </p>

            <div className="h-1.5 rounded-full bg-[#141210] overflow-hidden mb-3.5">
              <div
                className="h-full bg-gradient-to-r from-[#B87524] to-[#E8B86D] rounded-full transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="space-y-2">
              {PLAN_SCHEDULE.map(({ day, reps }) => {
                const doneCount = Math.min(reps, progress[day] || 0);
                const isCurrent = Number(currentDay) === day;
                const isComplete = doneCount === reps;

                return (
                  <div
                    key={day}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl border transition ${
                      isCurrent
                        ? 'bg-[#D4943A]/10 border-[#D8A256]/40'
                        : isComplete
                        ? 'bg-[#141210] border-[#79A87D]/35'
                        : 'bg-[#141210] border-white/20'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDay(day)}
                      className="flex items-center gap-2 text-left"
                    >
                      <span className="text-sm font-semibold text-[#F8F3EC]">Day {day}</span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full ${
                          isCurrent
                            ? 'bg-[#D4943A]/28 text-[#F0C276]'
                            : 'bg-white/5 text-[#9E9386]'
                        }`}
                      >
                        {reps}x
                      </span>
                    </button>

                    <div className="flex items-center gap-2">
                      {Array.from({ length: reps }).map((_, idx) => {
                        const checked = idx < doneCount;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => toggleRep(day, idx)}
                            aria-label={`Day ${day} check-in ${idx + 1}`}
                            className={`w-7 h-7 rounded-full flex items-center justify-center border transition active:scale-90 ${
                              checked
                                ? 'bg-gradient-to-br from-[#E2A852] to-[#C68029] border-transparent text-[#16120E]'
                                : 'border-white/25 text-transparent hover:border-[#D8A256]/60'
                            }`}
                          >
                            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                              <path d="M3.5 8.5l3 3 6-6.5" />
                            </svg>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <div className="bg-[#24201C] border border-white/20 rounded-2xl p-6 text-center">
          <p className="font-display text-2xl text-[#CCC1B5]">
            {verseScope === 'personal' ? 'Pick your own verse' : 'No group verse assigned yet'}
          </p>
          <p className="text-xs text-[#9E9386] mt-1">
            {verseScope === 'personal'
              ? 'Search above or tap + Paste to memorize a personal passage alongside the group verse.'
              : 'Use "My Verse" to study your own passage anytime.'}
          </p>
        </div>
      )}

      {/* Past / Saved Verses History */}
      {history.length > 0 && (
        <div className="bg-[#24201C] border border-white/20 rounded-2xl p-4 shadow-lg">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="w-full flex items-center justify-between text-left"
          >
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
              {verseScope === 'personal' ? 'My Verse History' : 'Group Verse History'} ({history.length})
            </span>
            <span className="text-xs text-[#9E9386]">
              {showHistory ? 'Hide' : 'Manage'}
            </span>
          </button>

          {showHistory && (
            <div className="space-y-2 mt-3">
              {history.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#141210] border ${
                    item.is_active ? 'border-[#E8B86D]/50' : 'border-white/15'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#F8F3EC] truncate">
                        {item.reference}
                      </span>
                      <span className="text-[10px] text-[#9E9386] uppercase font-semibold">
                        {item.translation}
                      </span>
                      {item.is_active && (
                        <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#D4943A]/15 text-[#F0C276]">
                          Active
                        </span>
                      )}
                    </div>
                  </div>

                  {canEditCurrentScope && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!item.is_active && (
                        <button
                          type="button"
                          onClick={() => handleActivateHistory(item)}
                          className="text-[11px] px-2 py-1 rounded-lg bg-[#D4943A]/15 text-[#F0C276] hover:bg-[#D4943A]/25"
                        >
                          Use
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteVerse(item)}
                        className="p-1 rounded-lg text-[#9E9386] hover:text-[#E07A6A] transition"
                        title={`Delete ${item.reference}`}
                        aria-label={`Delete ${item.reference}`}
                      >
                        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className="w-3.5 h-3.5">
                          <path d="M3 4h10M6 4V2.5h4V4M4.5 4l.6 9.5h5.8l.6-9.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quick Paste Modal (for NKJV, NASB, ESV, or any custom translation) */}
      {showPasteModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowPasteModal(false);
          }}
        >
          <div className="w-full max-w-md bg-[#24201C] border border-[#E8B86D]/50 rounded-2xl p-4 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-2xl font-semibold text-[#F0C276]">
                {editingVerseId ? 'Edit' : 'Paste'} {verseScope === 'group' ? 'Group' : 'Personal'} Verse
              </h3>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="text-[#B2A699] hover:text-[#F8F3EC] text-xl leading-none px-1"
              >
                &times;
              </button>
            </div>

            {pasteNote && (
              <p className="text-xs text-[#CCC1B5] bg-[#D4943A]/10 border border-[#E8B86D]/40 rounded-xl px-3 py-2 mb-3">
                {pasteNote}
              </p>
            )}

            <form onSubmit={handlePasteSubmit} className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={pasteRef}
                  onChange={(e) => setPasteRef(e.target.value)}
                  placeholder="e.g. Ephesians 4:22-24"
                  required
                  className="flex-1 px-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
                />
                <input
                  type="text"
                  value={pasteTrans}
                  onChange={(e) => setPasteTrans(e.target.value.toUpperCase())}
                  placeholder="NKJV"
                  maxLength={10}
                  className="w-20 px-2.5 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm font-semibold text-center text-[#F0C276] focus:outline-none focus:border-[#D8A256]/45"
                />
              </div>

              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="Paste the verse text from Blue Letter Bible or Bible Gateway..."
                required
                className="w-full px-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setPasteText((prev) => cleanCopiedVerseText(prev));
                    showToast('Cleaned footnote & copy tags');
                  }}
                  className="text-[11px] text-[#F0C276] hover:underline"
                >
                  Clean Blue Letter Bible tags
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowPasteModal(false)}
                  className="flex-1 py-2.5 rounded-xl text-xs font-medium border border-white/15 text-[#CCC1B5]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loadingVerse}
                  className="flex-1 py-2.5 rounded-xl text-xs font-semibold text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029] disabled:opacity-60"
                >
                  {loadingVerse ? 'Saving...' : editingVerseId ? 'Save Changes' : verseScope === 'group' ? 'Assign Verse' : 'Save Verse'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
