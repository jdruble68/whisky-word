import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api.js';

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function formatDateLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export default function NotesTab({ user, showToast }) {
  const [scope, setScope] = useState('mine'); // 'mine' | 'group'
  const [notes, setNotes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState('all'); // 'all' | number
  const [draftCategoryId, setDraftCategoryId] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [taggingNoteId, setTaggingNoteId] = useState(null);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [shareNew, setShareNew] = useState(false);
  const [loading, setLoading] = useState(true);
  const feedEndRef = useRef(null);

  async function loadCategories() {
    try {
      const data = await apiFetch('/api/notes/categories');
      setCategories(data.categories || []);
    } catch {
      // non-blocking
    }
  }

  async function loadNotes(activeScope = scope, q = search, catId = selectedCategoryId) {
    setLoading(true);
    try {
      const params = new URLSearchParams({ scope: activeScope });
      if (q.trim()) params.set('q', q.trim());
      if (activeScope === 'mine' && catId !== 'all') {
        params.set('categoryId', String(catId));
      }
      const data = await apiFetch(`/api/notes?${params.toString()}`);
      setNotes(data.notes || []);
    } catch (err) {
      showToast(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCategories();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadNotes(scope, search, selectedCategoryId);
    }, 180);
    return () => clearTimeout(timer);
  }, [scope, search, selectedCategoryId]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [notes.length, scope]);

  function handleSelectFilterCategory(catId) {
    setSelectedCategoryId(catId);
    setDraftCategoryId(catId === 'all' ? '' : String(catId));
  }

  async function handleCreateCategory(e) {
    e.preventDefault();
    const name = newCategoryName.trim();
    if (!name) return;
    try {
      const { category } = await apiFetch('/api/notes/categories', {
        method: 'POST',
        body: JSON.stringify({ name })
      });
      setCategories((prev) => [...prev, category].sort((a, b) => a.name.localeCompare(b.name)));
      setNewCategoryName('');
      setAddingCategory(false);
      handleSelectFilterCategory(category.id);
      showToast(`Created "${category.name}"`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleDeleteCategory(cat) {
    try {
      await apiFetch(`/api/notes/categories/${cat.id}`, { method: 'DELETE' });
      setCategories((prev) => prev.filter((c) => c.id !== cat.id));
      if (selectedCategoryId === cat.id) {
        setSelectedCategoryId('all');
        setDraftCategoryId('');
      }
      setNotes((prev) =>
        prev.map((n) => (n.category_id === cat.id ? { ...n, category_id: null, category_name: null } : n))
      );
      showToast(`Removed "${cat.name}" (notes kept)`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleAssignNoteCategory(note, nextCatId) {
    const categoryId = nextCatId ? Number(nextCatId) : null;
    try {
      const { note: updated } = await apiFetch(`/api/notes/${note.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ category_id: categoryId })
      });
      setNotes((prev) => {
        if (scope === 'mine' && selectedCategoryId !== 'all' && updated.category_id !== selectedCategoryId) {
          return prev.filter((n) => n.id !== note.id);
        }
        return prev.map((n) => (n.id === note.id ? updated : n));
      });
      setTaggingNoteId(null);
      loadCategories();
      showToast(updated.category_name ? `Tagged: ${updated.category_name}` : 'Category cleared');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleSend(e) {
    e.preventDefault();
    const content = draft.trim();
    if (!content) return;
    try {
      const isShared = scope === 'group' ? true : shareNew;
      const categoryId = scope === 'mine' && draftCategoryId ? Number(draftCategoryId) : null;
      const { note } = await apiFetch('/api/notes', {
        method: 'POST',
        body: JSON.stringify({ content, is_shared: isShared, category_id: categoryId })
      });
      setDraft('');
      setNotes((prev) => [...prev, note]);
      loadCategories();
      if (isShared && scope === 'mine') {
        showToast('Saved & shared to group board');
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  async function togglePin(note) {
    try {
      const { note: updated } = await apiFetch(`/api/notes/${note.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_pinned: !note.is_pinned })
      });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? updated : n)));
      showToast(updated.is_pinned ? 'Pinned to top' : 'Unpinned');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function toggleShare(note) {
    try {
      const { note: updated } = await apiFetch(`/api/notes/${note.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_shared: !note.is_shared })
      });
      setNotes((prev) => {
        if (scope === 'group' && !updated.is_shared) {
          return prev.filter((n) => n.id !== note.id);
        }
        return prev.map((n) => (n.id === note.id ? updated : n));
      });
      showToast(updated.is_shared ? 'Shared to group board' : 'Moved to private');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteNote(note) {
    try {
      await apiFetch(`/api/notes/${note.id}`, { method: 'DELETE' });
      setNotes((prev) => prev.filter((n) => n.id !== note.id));
      loadCategories();
      showToast('Note removed');
    } catch (err) {
      showToast(err.message);
    }
  }

  const pinnedNotes = notes.filter((n) => n.is_pinned);
  let lastDate = '';

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Scope Switcher + Search + Categories */}
      <div className="px-4 pt-3 pb-2 space-y-2.5 shrink-0">
        <div className="grid grid-cols-2 gap-1 bg-[#141210] p-1 rounded-xl border border-white/20">
          <button
            type="button"
            onClick={() => setScope('mine')}
            className={`py-1.5 rounded-lg text-xs font-semibold transition ${
              scope === 'mine'
                ? 'bg-[#D4943A]/28 text-[#F0C276] border border-[#E8B86D]/45'
                : 'text-[#B2A699]'
            }`}
          >
            My Notes
          </button>
          <button
            type="button"
            onClick={() => setScope('group')}
            className={`py-1.5 rounded-lg text-xs font-semibold transition ${
              scope === 'group'
                ? 'bg-[#D4943A]/28 text-[#F0C276] border border-[#E8B86D]/45'
                : 'text-[#B2A699]'
            }`}
          >
            Group Board
          </button>
        </div>

        <div className="relative">
          <svg
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            className="w-4 h-4 text-[#9E9386] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          >
            <circle cx="9" cy="9" r="5.5" />
            <path d="M13.5 13.5L17 17" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={scope === 'group' ? 'Search group reflections...' : 'Search thoughts, prayers, verses...'}
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/40"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9E9386] hover:text-[#F8F3EC] text-lg leading-none"
              aria-label="Clear search"
            >
              &times;
            </button>
          )}
        </div>

        {/* Instagram-style Category Filter Strip (My Notes only) */}
        {scope === 'mine' && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin pb-0.5">
              <button
                type="button"
                onClick={() => handleSelectFilterCategory('all')}
                className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap border transition shrink-0 ${
                  selectedCategoryId === 'all'
                    ? 'bg-[#D4943A]/28 border-[#D8A256]/45 text-[#F0C276]'
                    : 'bg-[#141210] border-white/20 text-[#B2A699] hover:text-[#F8F3EC]'
                }`}
              >
                All
              </button>

              {categories.map((cat) => {
                const active = selectedCategoryId === cat.id;
                return (
                  <div
                    key={cat.id}
                    className={`inline-flex items-center rounded-full border transition shrink-0 ${
                      active
                        ? 'bg-[#D4943A]/28 border-[#D8A256]/45 text-[#F0C276]'
                        : 'bg-[#141210] border-white/20 text-[#B2A699] hover:text-[#F8F3EC]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectFilterCategory(cat.id)}
                      className="pl-3 pr-2 py-1 text-xs font-semibold whitespace-nowrap"
                    >
                      {cat.name}
                      {cat.note_count > 0 && (
                        <span className="ml-1 text-[10px] opacity-70">{cat.note_count}</span>
                      )}
                    </button>
                    {active && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat)}
                        className="pr-2 pl-0.5 text-xs opacity-70 hover:opacity-100 hover:text-[#E07A6A]"
                        title={`Delete "${cat.name}" category`}
                        aria-label={`Delete ${cat.name}`}
                      >
                        &times;
                      </button>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => setAddingCategory((v) => !v)}
                className="px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap border border-dashed border-white/15 text-[#CCC1B5] hover:border-[#D8A256]/40 hover:text-[#F0C276] shrink-0"
              >
                {addingCategory ? 'Cancel' : '+ Category'}
              </button>
            </div>

            {addingCategory && (
              <form onSubmit={handleCreateCategory} className="flex gap-1.5">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="e.g. Spiritual Protein, Education, Leadership..."
                  maxLength={40}
                  autoFocus
                  className="flex-1 px-3 py-1.5 rounded-xl bg-[#141210] border border-[#E8B86D]/50 text-xs text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-xl bg-[#D4943A] text-[#14110E] text-xs font-semibold shrink-0"
                >
                  Add
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Pinned Strip */}
      {pinnedNotes.length > 0 && (
        <div className="mx-4 mb-2 px-3 py-2.5 rounded-xl bg-[#D4943A]/10 border border-[#E8B86D]/45 shrink-0">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#F0C276]">
              Pinned ({pinnedNotes.length})
            </span>
          </div>
          <div className="space-y-1.5 max-h-28 overflow-y-auto scrollbar-thin">
            {pinnedNotes.map((n) => (
              <div
                key={`pin-${n.id}`}
                className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0F0E0D]/60 text-xs text-[#F8F3EC]"
              >
                <p className="whitespace-pre-wrap break-words leading-snug flex-1">
                  {scope === 'group' && (
                    <span className="text-[#F0C276] font-semibold mr-1">{n.author_name}:</span>
                  )}
                  {n.content}
                </p>
                {n.user_id === user.id && (
                  <button
                    type="button"
                    onClick={() => togglePin(n)}
                    className="text-[#F0C276] shrink-0 opacity-80 hover:opacity-100"
                    title="Unpin"
                  >
                    &times;
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-2 space-y-2.5 scrollbar-thin min-h-0">
        {loading && notes.length === 0 ? (
          <p className="text-center text-sm text-[#9E9386] py-10">Loading notes...</p>
        ) : notes.length === 0 ? (
          <div className="text-center py-12 px-4">
            <p className="font-display text-2xl text-[#CCC1B5]">
              {scope === 'group' ? 'The table is quiet' : 'A quiet page'}
            </p>
            <p className="text-sm text-[#9E9386] mt-1">
              {scope === 'group'
                ? 'Share a thought, verse, or prayer request with the group.'
                : selectedCategoryId !== 'all'
                ? 'No notes in this category yet. Type one below or tag an existing note.'
                : 'Type a quick note or prayer reminder below.'}
            </p>
          </div>
        ) : (
          notes.map((note) => {
            const isMine = note.user_id === user.id;
            const dateLabel = formatDateLabel(note.created_at);
            const showDate = dateLabel !== lastDate;
            lastDate = dateLabel;

            return (
              <React.Fragment key={note.id}>
                {showDate && (
                  <div className="text-center my-2">
                    <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-[#9E9386] bg-white/5 px-2.5 py-0.5 rounded-full">
                      {dateLabel}
                    </span>
                  </div>
                )}

                <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                  <article
                    className={`max-w-[90%] px-3.5 py-2.5 border shadow-md ${
                      isMine
                        ? 'rounded-2xl rounded-br-sm bg-[#27221D]'
                        : 'rounded-2xl rounded-bl-sm bg-[#1B1815]'
                    } ${
                      note.is_pinned ? 'border-[#D8A256]/40' : 'border-white/20'
                    }`}
                  >
                    {(scope === 'group' || (scope === 'mine' && (note.is_shared || note.category_name))) && (
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        {scope === 'group' && (
                          <span className="text-[11px] font-semibold text-[#F0C276]">
                            {isMine ? 'You' : note.author_name}
                          </span>
                        )}
                        {note.is_shared && scope === 'mine' && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#F0C276] bg-[#D4943A]/15 px-1.5 py-0.5 rounded-full">
                            Shared
                          </span>
                        )}
                        {scope === 'mine' && note.category_name && (
                          <button
                            type="button"
                            onClick={() =>
                              setTaggingNoteId(taggingNoteId === note.id ? null : note.id)
                            }
                            className="text-[10px] font-semibold uppercase tracking-wider text-[#D7CFC5] bg-white/10 hover:bg-white/15 px-1.5 py-0.5 rounded-full"
                            title="Change category"
                          >
                            {note.category_name}
                          </button>
                        )}
                      </div>
                    )}

                    <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words text-[#F8F3EC]">
                      {note.content}
                    </p>

                    {taggingNoteId === note.id && isMine && scope === 'mine' && (
                      <div className="mt-2 pt-2 border-t border-white/20 flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleAssignNoteCategory(note, null)}
                          className={`px-2 py-0.5 rounded-full text-[11px] border ${
                            !note.category_id
                              ? 'bg-[#D4943A]/28 border-[#D8A256]/40 text-[#F0C276]'
                              : 'border-white/20 text-[#B2A699]'
                          }`}
                        >
                          None
                        </button>
                        {categories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => handleAssignNoteCategory(note, cat.id)}
                            className={`px-2 py-0.5 rounded-full text-[11px] border ${
                              note.category_id === cat.id
                                ? 'bg-[#D4943A]/28 border-[#D8A256]/40 text-[#F0C276]'
                                : 'border-white/20 text-[#CCC1B5] hover:text-[#F8F3EC]'
                            }`}
                          >
                            {cat.name}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 mt-2 text-[#9E9386]">
                      <span className="text-[11px] mr-auto">{formatTime(note.created_at)}</span>

                      {!isMine && scope === 'group' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch('/api/reports', {
                                method: 'POST',
                                body: JSON.stringify({ target_type: 'note', target_id: note.id })
                              });
                              showToast('Reported to group moderator');
                            } catch (err) {
                              showToast(err.message);
                            }
                          }}
                          className="text-[10px] text-[#9E9386] hover:text-[#E07A6A] transition"
                          title="Report content"
                        >
                          Report
                        </button>
                      )}

                      {isMine && (
                        <>
                          {scope === 'mine' && (
                            <button
                              type="button"
                              onClick={() =>
                                setTaggingNoteId(taggingNoteId === note.id ? null : note.id)
                              }
                              className={`text-[11px] px-1.5 py-0.5 rounded transition ${
                                taggingNoteId === note.id || note.category_id
                                  ? 'text-[#F0C276]'
                                  : 'hover:text-[#F8F3EC]'
                              }`}
                              title="Assign category"
                            >
                              {note.category_name ? 'Tag' : '+ Tag'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => toggleShare(note)}
                            className={`text-[11px] px-1.5 py-0.5 rounded transition ${
                              note.is_shared
                                ? 'text-[#F0C276] bg-[#D4943A]/15'
                                : 'hover:text-[#F8F3EC]'
                            }`}
                            title={note.is_shared ? 'Remove from group board' : 'Share to group'}
                          >
                            {note.is_shared ? 'Shared' : 'Share'}
                          </button>

                          <button
                            type="button"
                            onClick={() => togglePin(note)}
                            className={`p-0.5 rounded transition ${
                              note.is_pinned ? 'text-[#F0C276]' : 'hover:text-[#F8F3EC]'
                            }`}
                            title={note.is_pinned ? 'Unpin note' : 'Pin to top'}
                          >
                            <svg viewBox="0 0 16 16" fill={note.is_pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.3" className="w-3.5 h-3.5">
                              <path d="M9.828.722a.5.5 0 0 1 .354.146l4.95 4.95a.5.5 0 0 1-.707.707l-.707-.707-3.536 3.536.707 2.828a.5.5 0 0 1-.839.475L6.5 9.104l-4.293 4.293a.5.5 0 0 1-.707-.707L5.793 8.4 2.24 4.846a.5.5 0 0 1 .475-.839l2.828.707 3.536-3.536-.707-.707a.5.5 0 0 1 .354-.854z" />
                            </svg>
                          </button>

                          <button
                            type="button"
                            onClick={() => deleteNote(note)}
                            className="p-0.5 rounded hover:text-[#E07A6A] transition"
                            title="Delete note"
                          >
                            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className="w-3.5 h-3.5">
                              <path d="M3 4h10M6 4V2.5h4V4M4.5 4l.6 9.5h5.8l.6-9.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                </div>
              </React.Fragment>
            );
          })
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Composer */}
      <div className="px-3.5 py-2.5 bg-[#161311]/95 border-t border-white/20 shrink-0">
        {scope === 'mine' && (
          <div className="flex items-center justify-between gap-2 mb-2">
            <button
              type="button"
              onClick={() => setShareNew((v) => !v)}
              className={`text-[11px] font-medium px-2.5 py-1 rounded-full border transition shrink-0 ${
                shareNew
                  ? 'bg-[#D4943A]/28 border-[#D8A256]/40 text-[#F0C276]'
                  : 'bg-transparent border-white/20 text-[#B2A699]'
              }`}
            >
              {shareNew ? 'Posting to My Notes + Group' : '+ Share to Group'}
            </button>

            {categories.length > 0 && (
              <select
                value={draftCategoryId}
                onChange={(e) => setDraftCategoryId(e.target.value)}
                className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-[#0F0E0D] border border-white/20 text-[#CCC1B5] focus:outline-none focus:border-[#D8A256]/40 max-w-[160px]"
                aria-label="Note category"
              >
                <option value="">No Category</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {cat.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        <form onSubmit={handleSend} className="flex items-end gap-2">
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend(e);
              }
            }}
            placeholder={
              scope === 'group'
                ? 'Post an encouragement or prayer request...'
                : 'Capture a thought, prayer, or word...'
            }
            className="flex-1 min-h-[40px] max-h-28 resize-none px-3.5 py-2 rounded-2xl bg-[#0F0E0D] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
          />
          <button
            type="submit"
            className="w-10 h-10 rounded-full bg-gradient-to-br from-[#E2A852] to-[#C68029] text-[#16120E] flex items-center justify-center shrink-0 active:scale-95 transition"
            aria-label="Send note"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </button>
        </form>
      </div>
    </div>
  );
}
