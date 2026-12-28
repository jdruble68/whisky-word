import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';

const CATEGORIES = ['All', 'Whiskey', 'Bourbon', 'Rye', 'Scotch', 'Cocktail', 'Other'];
const FORM_CATEGORIES = CATEGORIES.slice(1);

function StarRow({ value, onChange, size = 'md' }) {
  const cls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-6 h-6';
  return (
    <div className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= value;
        const El = onChange ? 'button' : 'span';
        return (
          <El
            key={star}
            {...(onChange
              ? {
                  type: 'button',
                  onClick: () => onChange(star),
                  'aria-label': `Rate ${star} star${star > 1 ? 's' : ''}`
                }
              : {})}
            className={`${onChange ? 'cursor-pointer active:scale-90 transition' : ''} ${
              filled ? 'text-[#F0C276]' : 'text-white/20'
            }`}
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className={cls}>
              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.286 3.96a1 1 0 00.95.69h4.162c.969 0 1.371 1.24.588 1.81l-3.368 2.448a1 1 0 00-.364 1.118l1.287 3.96c.3.921-.755 1.688-1.54 1.118l-3.368-2.448a1 1 0 00-1.176 0l-3.368 2.448c-.784.57-1.838-.197-1.539-1.118l1.287-3.96a1 1 0 00-.364-1.118L2.063 9.387c-.783-.57-.38-1.81.588-1.81h4.162a1 1 0 00.95-.69l1.286-3.96z" />
            </svg>
          </El>
        );
      })}
    </div>
  );
}

export default function PoursTab({ user, isGroupAdmin, showToast }) {
  const isAdmin = typeof isGroupAdmin === 'boolean' ? isGroupAdmin : Boolean(user?.is_admin);
  const [pours, setPours] = useState([]);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

  // Add form state
  const [name, setName] = useState('');
  const [formCategory, setFormCategory] = useState('Bourbon');
  const [distillery, setDistillery] = useState('');
  const [notes, setNotes] = useState('');
  const [initialRating, setInitialRating] = useState(0);
  const [editingPourId, setEditingPourId] = useState(null);
  const [saving, setSaving] = useState(false);

  // Expanded comments & per-card rating drafts
  const [expandedId, setExpandedId] = useState(null);
  const [commentDrafts, setCommentDrafts] = useState({});

  async function loadPours(cat = category, q = search) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (cat && cat !== 'All') params.set('category', cat);
      if (q.trim()) params.set('q', q.trim());
      const data = await apiFetch(`/api/pours?${params.toString()}`);
      setPours(data.pours || []);
    } catch (err) {
      showToast(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => loadPours(category, search), 180);
    return () => clearTimeout(t);
  }, [category, search]);

  function openAddModal() {
    setEditingPourId(null);
    setName('');
    setFormCategory('Bourbon');
    setDistillery('');
    setNotes('');
    setInitialRating(0);
    setShowAdd(true);
  }

  function openEditModal(pour) {
    setEditingPourId(pour.id);
    setName(pour.name || '');
    setFormCategory(pour.category || 'Whiskey');
    setDistillery(pour.distillery || '');
    setNotes(pour.notes || '');
    setInitialRating(0);
    setShowAdd(true);
  }

  async function handleAddPour(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (editingPourId) {
        await apiFetch(`/api/pours/${editingPourId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            category: formCategory,
            distillery: distillery.trim(),
            notes: notes.trim()
          })
        });
        showToast('Pour updated');
      } else {
        await apiFetch('/api/pours', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            category: formCategory,
            distillery: distillery.trim(),
            notes: notes.trim(),
            rating: initialRating
          })
        });
        showToast('Pour added to the shelf!');
      }
      setEditingPourId(null);
      setName('');
      setDistillery('');
      setNotes('');
      setInitialRating(0);
      setShowAdd(false);
      await loadPours(category, search);
    } catch (err) {
      showToast(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRate(pour, star, explicitComment = undefined) {
    const comment = explicitComment !== undefined ? explicitComment : (commentDrafts[pour.id] ?? pour.my_comment ?? '');
    try {
      await apiFetch(`/api/pours/${pour.id}/rate`, {
        method: 'PUT',
        body: JSON.stringify({ rating: star, comment })
      });
      await loadPours(category, search);
      showToast(`Rated ${pour.name} ${star}/5`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleDelete(pour) {
    try {
      await apiFetch(`/api/pours/${pour.id}`, { method: 'DELETE' });
      setPours((prev) => prev.filter((p) => p.id !== pour.id));
      showToast(`Removed ${pour.name}`);
    } catch (err) {
      showToast(err.message);
    }
  }

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Toolbar */}
      <div className="px-4 pt-3 pb-2 space-y-2.5 shrink-0">
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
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
              placeholder="Search whiskeys or cocktails..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
            />
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029] whitespace-nowrap active:scale-95 transition"
          >
            + Add Pour
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`text-[11px] font-medium px-2.5 py-1 rounded-full border whitespace-nowrap transition ${
                category === cat
                  ? 'bg-[#D4943A]/28 border-[#D8A256]/40 text-[#F0C276]'
                  : 'bg-[#2E2822]/80 border-white/20 text-[#CCC1B5]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Pours List */}
      <div className="flex-1 overflow-y-auto px-4 py-2 pb-6 space-y-3 scrollbar-thin min-h-0">
        {loading && pours.length === 0 ? (
          <p className="text-center text-sm text-[#9E9386] py-10">Loading the shelf...</p>
        ) : pours.length === 0 ? (
          <div className="text-center py-12 px-4">
            <p className="font-display text-2xl text-[#CCC1B5]">Empty shelf</p>
            <p className="text-xs text-[#9E9386] mt-1">
              Tap <strong className="text-[#F0C276]">+ Add Pour</strong> to share a bottle or mixed drink for the group to rate.
            </p>
          </div>
        ) : (
          pours.map((pour) => {
            const isExpanded = expandedId === pour.id;
            const canDelete = pour.added_by === user.id || isAdmin;
            const commentVal = commentDrafts[pour.id] ?? pour.my_comment ?? '';

            return (
              <article
                key={pour.id}
                className="bg-[#24201C] border border-white/20 rounded-2xl p-4 shadow-lg"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-display text-2xl font-semibold text-[#F8F3EC] leading-tight">
                        {pour.name}
                      </h3>
                      <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full bg-[#D4943A]/15 border border-[#E8B86D]/45 text-[#F0C276]">
                        {pour.category}
                      </span>
                    </div>
                    <p className="text-xs text-[#9E9386] mt-0.5">
                      {pour.distillery ? `${pour.distillery} · ` : ''}
                      Shared by {pour.added_by_name}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    {pour.avg_rating !== null ? (
                      <>
                        <div className="text-sm font-semibold text-[#F0C276]">
                          {pour.avg_rating.toFixed(1)} ★
                        </div>
                        <div className="text-[10px] text-[#9E9386]">
                          {pour.rating_count} {pour.rating_count === 1 ? 'rating' : 'ratings'}
                        </div>
                      </>
                    ) : (
                      <div className="text-[11px] text-[#9E9386]">Unrated</div>
                    )}
                  </div>
                </div>

                {pour.notes && (
                  <p className="text-sm text-[#D6CEC2] leading-relaxed mt-2.5 whitespace-pre-wrap">
                    {pour.notes}
                  </p>
                )}

                {/* User's rating controls */}
                <div className="mt-3 pt-3 border-t border-white/15 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#CCC1B5]">Your rating:</span>
                    <StarRow
                      value={pour.my_rating || 0}
                      onChange={(star) => handleRate(pour, star)}
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : pour.id)}
                      className="text-[11px] text-[#F0C276] hover:underline"
                    >
                      {isExpanded ? 'Hide' : `Notes (${pour.rating_count})`}
                    </button>
                    {canDelete && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(pour)}
                          className="text-[11px] text-[#CCC1B5] hover:text-[#F0C276] transition"
                          title={`Edit ${pour.name}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(pour)}
                          className="p-1 rounded text-[#9E9386] hover:text-[#E07A6A] transition"
                          title={`Remove ${pour.name}`}
                        >
                          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className="w-3.5 h-3.5">
                            <path d="M3 4h10M6 4V2.5h4V4M4.5 4l.6 9.5h5.8l.6-9.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Expanded tasting notes & member ratings */}
                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-white/15 space-y-2.5">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const stars = pour.my_rating || 3;
                        handleRate(pour, stars, commentVal);
                      }}
                      className="flex gap-1.5"
                    >
                      <input
                        type="text"
                        value={commentVal}
                        onChange={(e) =>
                          setCommentDrafts((prev) => ({ ...prev, [pour.id]: e.target.value }))
                        }
                        placeholder="Add your tasting note..."
                        maxLength={400}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#141210] border border-white/20 text-xs text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#D4943A]/28 border border-[#E8B86D]/50 text-[#F0C276]"
                      >
                        Save
                      </button>
                    </form>

                    {pour.ratings.length > 0 ? (
                      <div className="space-y-1.5">
                        {pour.ratings.map((r) => (
                          <div
                            key={`${pour.id}-${r.user_id}`}
                            className="px-2.5 py-2 rounded-lg bg-[#141210] border border-white/15"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#F8F3EC]">{r.user_name}</span>
                              <StarRow value={r.rating} size="sm" />
                            </div>
                            {r.comment && (
                              <p className="text-xs text-[#CCC1B5] mt-1">{r.comment}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#9E9386]">No ratings yet — be the first to rate it!</p>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Add Pour Modal */}
      {showAdd && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAdd(false);
          }}
        >
          <div className="w-full max-w-md bg-[#24201C] border border-[#E8B86D]/50 rounded-2xl p-4 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-2xl font-semibold text-[#F0C276]">
                {editingPourId ? 'Edit Pour' : 'Share a Pour'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="text-[#B2A699] hover:text-[#F8F3EC] text-xl leading-none px-1"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleAddPour} className="space-y-3">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Drink name (e.g. Buffalo Trace or Old Fashioned)"
                required
                className="w-full px-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
              />

              <div className="flex gap-2">
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-xs font-semibold text-[#F0C276]"
                >
                  {FORM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={distillery}
                  onChange={(e) => setDistillery(e.target.value)}
                  placeholder="Distillery / Maker (optional)"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
                />
              </div>

              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tasting notes, recipe, or story (optional)..."
                className="w-full px-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/45"
              />

              {!editingPourId && (
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs text-[#CCC1B5]">Initial rating (optional):</span>
                  <StarRow value={initialRating} onChange={setInitialRating} />
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="flex-1 py-2.5 rounded-xl text-xs font-medium border border-white/15 text-[#CCC1B5]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 py-2.5 rounded-xl text-xs font-semibold text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingPourId ? 'Save Changes' : 'Add to Shelf'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
