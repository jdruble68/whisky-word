import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { PLAN_SCHEDULE, TOTAL_WEEK_REPS, toFirstLetterHints } from '../lib/schedule.js';

const QUICK_REFS = [
  'Proverbs 27:17',
  'John 3:16',
  'Psalm 23:1-3',
  'Romans 8:28',
  'Philippians 4:6-7',
  'Joshua 1:9'
];

export default function MemorizeTab({ currentDay, onSelectDay, onVerseChange, showToast }) {
  const [verse, setVerse] = useState(null);
  const [progress, setProgress] = useState({}); // { day_number: completed_count }
  const [query, setQuery] = useState('');
  const [translation, setTranslation] = useState('web');
  const [loadingVerse, setLoadingVerse] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [mode, setMode] = useState('full'); // 'full' | 'first-letter' | 'hidden'
  const [peeking, setPeeking] = useState(false);

  async function loadActiveVerse() {
    try {
      const data = await apiFetch('/api/verses/active');
      if (data.verse) {
        setVerse(data.verse);
        onVerseChange?.(data.verse);
        const progData = await apiFetch(`/api/progress?verseId=${data.verse.id}`);
        const map = {};
        for (const row of progData.progress || []) {
          map[row.day_number] = row.completed_count;
        }
        setProgress(map);
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  useEffect(() => {
    loadActiveVerse();
  }, []);

  async function searchAndSetVerse(refText) {
    const cleanRef = refText.trim();
    if (!cleanRef) return;
    setLoadingVerse(true);
    setSearchError('');

    try {
      const res = await fetch(
        `https://bible-api.com/${encodeURIComponent(cleanRef)}?translation=${encodeURIComponent(translation)}`
      );
      if (!res.ok) throw new Error('Passage not found. Try e.g. "Romans 8:28".');
      const data = await res.json();
      if (!data.text) throw new Error('No verse text returned.');

      const cleanedText = data.text.replace(/\s+/g, ' ').trim();
      const saved = await apiFetch('/api/verses', {
        method: 'POST',
        body: JSON.stringify({
          reference: data.reference || cleanRef,
          text: cleanedText,
          translation: (data.translation_id || translation).toUpperCase()
        })
      });

      setVerse(saved.verse);
      onVerseChange?.(saved.verse);
      setProgress({});
      setPeeking(false);
      setQuery('');
      showToast(`Group verse set to ${saved.verse.reference}`);
    } catch (err) {
      setSearchError(err.message || 'Could not reach bible-api.com');
    } finally {
      setLoadingVerse(false);
    }
  }

  async function toggleRep(day, repIndex) {
    if (!verse) return;
    const currentCount = progress[day] || 0;
    const nextCount = repIndex < currentCount ? repIndex : repIndex + 1;

    setProgress((prev) => ({ ...prev, [day]: nextCount }));
    try {
      await apiFetch('/api/progress', {
        method: 'PUT',
        body: JSON.stringify({
          verse_id: verse.id,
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
      loadActiveVerse();
    }
  }

  async function handleReset() {
    if (!verse) return;
    try {
      await apiFetch(`/api/progress/${verse.id}`, { method: 'DELETE' });
      setProgress({});
      onSelectDay(1);
      showToast('Tracker reset for this verse');
    } catch (err) {
      showToast(err.message);
    }
  }

  const completedTotal = PLAN_SCHEDULE.reduce(
    (sum, item) => sum + Math.min(item.reps, progress[item.day] || 0),
    0
  );
  const progressPct = Math.round((completedTotal / TOTAL_WEEK_REPS) * 100);

  return (
    <div className="h-full overflow-y-auto px-4 py-3.5 pb-6 space-y-3.5 scrollbar-thin">
      {/* Search & Set Group Verse */}
      <div className="bg-[#1F1B18] border border-white/10 rounded-2xl p-4 shadow-lg">
        <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#E8B86D]">
          Group Verse of the Week
        </span>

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
            className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#161412] border border-white/10 text-sm text-[#F2ECE4] placeholder-[#766C62] focus:outline-none focus:border-[#D8A256]/45"
          />
          <select
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            className="px-2 py-2 rounded-xl bg-[#161412] border border-white/10 text-xs font-semibold text-[#E8B86D] focus:outline-none"
          >
            <option value="web">WEB</option>
            <option value="kjv">KJV</option>
            <option value="asv">ASV</option>
            <option value="bbe">BBE</option>
          </select>
          <button
            type="submit"
            disabled={loadingVerse}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029] active:scale-95 transition disabled:opacity-60"
          >
            {loadingVerse ? '...' : 'Set'}
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {QUICK_REFS.map((ref) => (
            <button
              key={ref}
              type="button"
              onClick={() => {
                setQuery(ref);
                searchAndSetVerse(ref);
              }}
              className="text-[11px] px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/10 text-[#ABA094] hover:border-[#D8A256]/40 hover:text-[#E8B86D] transition"
            >
              {ref}
            </button>
          ))}
        </div>

        {searchError && (
          <p className="text-xs text-[#E07A6A] mt-2">{searchError}</p>
        )}
      </div>

      {/* Verse Active Recall Card */}
      {verse && (
        <div className="bg-gradient-to-b from-[#25201B] to-[#1C1916] border border-[#D8A256]/25 rounded-2xl p-4 shadow-xl">
          <div className="flex items-start justify-between mb-3">
            <div>
              <h2 className="font-display text-3xl font-semibold text-[#E8B86D] leading-tight">
                {verse.reference}
              </h2>
              <span className="text-[11px] uppercase tracking-widest text-[#766C62] font-semibold">
                {verse.translation}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1 bg-[#161412] p-1 rounded-xl border border-white/10 mb-4">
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
                    ? 'bg-[#D4943A]/20 text-[#E8B86D] border border-[#D8A256]/35 font-semibold'
                    : 'text-[#ABA094]'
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
                  : 'text-[20px] leading-relaxed text-[#F2ECE4]'
              } ${
                mode === 'hidden' && !peeking ? 'blur-md opacity-15 select-none pointer-events-none' : ''
              }`}
            >
              {mode === 'first-letter' ? toFirstLetterHints(verse.text) : verse.text}
            </p>

            {mode === 'hidden' && !peeking && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-center">
                <p className="font-display italic text-xl text-[#ABA094]">
                  Recite from cold memory
                </p>
                <button
                  type="button"
                  onClick={() => setPeeking(true)}
                  className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[#D4943A]/20 border border-[#D8A256]/40 text-[#E8B86D]"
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
              className="mt-3 text-xs text-[#E8B86D] underline underline-offset-4 block mx-auto"
            >
              Hide again
            </button>
          )}
        </div>
      )}

      {/* 7-Day Spaced Repetition Tracker */}
      <div className="bg-[#1F1B18] border border-white/10 rounded-2xl p-4 shadow-lg">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#E8B86D]">
            7-Day Spaced Repetition
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="text-xs text-[#766C62] hover:text-[#E8B86D] transition"
          >
            Reset
          </button>
        </div>

        <p className="text-xs text-[#ABA094] mb-3">
          {completedTotal} of {TOTAL_WEEK_REPS} repetitions completed
        </p>

        <div className="h-1.5 rounded-full bg-[#161412] overflow-hidden mb-3.5">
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
                    ? 'bg-[#161412] border-[#79A87D]/35'
                    : 'bg-[#161412] border-white/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectDay(day)}
                  className="flex items-center gap-2 text-left"
                >
                  <span className="text-sm font-semibold text-[#F2ECE4]">Day {day}</span>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full ${
                      isCurrent
                        ? 'bg-[#D4943A]/20 text-[#E8B86D]'
                        : 'bg-white/5 text-[#766C62]'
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
    </div>
  );
}
