import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';

export default function GroupsModal({
  isOpen,
  onClose,
  groups,
  pendingGroups,
  activeGroup,
  initialCode = '',
  onSelectGroup,
  onRefreshGroups,
  showToast
}) {
  const isGroupAdmin = activeGroup?.role === 'admin';
  const [tab, setTab] = useState(initialCode ? 'join' : 'mine');

  // Join by code / discover state
  const [inviteCode, setInviteCode] = useState(initialCode);
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverList, setDiscoverList] = useState([]);
  const [loadingDiscover, setLoadingDiscover] = useState(false);

  // Create group state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPolicy, setNewPolicy] = useState('invite_only');
  const [newDiscoverable, setNewDiscoverable] = useState(false);
  const [newShowPours, setNewShowPours] = useState(true);
  const [busy, setBusy] = useState(false);

  // Manage active group state
  const [editGroupName, setEditGroupName] = useState(activeGroup?.name || '');
  const [members, setMembers] = useState({ active: [], pending: [] });
  const [loadingMembers, setLoadingMembers] = useState(false);

  useEffect(() => {
    setEditGroupName(activeGroup?.name || '');
  }, [activeGroup?.id, activeGroup?.name]);

  useEffect(() => {
    if (initialCode) {
      setInviteCode(initialCode);
      setTab('join');
    }
  }, [initialCode]);

  useEffect(() => {
    if (!isOpen) return;
    if (tab === 'join') {
      loadDiscover(discoverQuery);
    } else if (tab === 'manage' && activeGroup && isGroupAdmin) {
      loadMembers();
    }
  }, [isOpen, tab, activeGroup?.id]);

  async function loadDiscover(q = '') {
    setLoadingDiscover(true);
    try {
      const data = await apiFetch(`/api/groups/discover?q=${encodeURIComponent(q)}`);
      setDiscoverList(data.groups || []);
    } catch {
      // ignore
    } finally {
      setLoadingDiscover(false);
    }
  }

  async function loadMembers() {
    if (!activeGroup) return;
    setLoadingMembers(true);
    try {
      const data = await apiFetch(`/api/groups/${activeGroup.id}/members`);
      setMembers({ active: data.active || [], pending: data.pending || [] });
    } catch {
      // ignore
    } finally {
      setLoadingMembers(false);
    }
  }

  if (!isOpen) return null;

  async function handleJoinByCode(e) {
    e.preventDefault();
    const raw = inviteCode.trim();
    // Support pasting a full invite URL or a raw code
    const match = raw.match(/[?&]join=([A-Za-z0-9-]+)/i);
    const code = (match ? match[1] : raw).toUpperCase();
    if (!code) return;

    setBusy(true);
    try {
      const res = await apiFetch('/api/groups/join', {
        method: 'POST',
        body: JSON.stringify({ code })
      });
      setInviteCode('');
      await onRefreshGroups(res.status === 'active' ? res.group.id : undefined);
      if (res.status === 'pending') {
        showToast(`Request sent to ${res.group.name} — awaiting admin approval`);
        setTab('mine');
      } else {
        showToast(`Joined ${res.group.name}`);
        onClose();
      }
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestDiscover(group) {
    setBusy(true);
    try {
      await apiFetch(`/api/groups/${group.id}/request`, { method: 'POST' });
      showToast(`Join request sent to ${group.name}`);
      await onRefreshGroups();
      loadDiscover(discoverQuery);
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateGroup(e) {
    e.preventDefault();
    if (newName.trim().length < 2) {
      showToast('Enter a group name (at least 2 characters)');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          description: newDesc.trim(),
          join_policy: newPolicy,
          is_discoverable: newDiscoverable,
          show_pours: newShowPours
        })
      });
      setNewName('');
      setNewDesc('');
      await onRefreshGroups(res.group.id);
      showToast(`Started "${res.group.name}"`);
      setTab('manage');
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLeaveGroup(g) {
    try {
      await apiFetch(`/api/groups/${g.id}/leave`, { method: 'DELETE' });
      showToast(`Left ${g.name}`);
      await onRefreshGroups();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleApprove(userId) {
    try {
      await apiFetch(`/api/groups/${activeGroup.id}/members/${userId}/approve`, { method: 'POST' });
      showToast('Member approved');
      await Promise.all([loadMembers(), onRefreshGroups()]);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleDecline(userId) {
    try {
      await apiFetch(`/api/groups/${activeGroup.id}/members/${userId}/decline`, { method: 'POST' });
      showToast('Request declined');
      await Promise.all([loadMembers(), onRefreshGroups()]);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleToggleRole(m) {
    const nextRole = m.role === 'admin' ? 'member' : 'admin';
    try {
      await apiFetch(`/api/groups/${activeGroup.id}/members/${m.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole })
      });
      showToast(nextRole === 'admin' ? `${m.name} is now Group Admin` : `Removed Group Admin from ${m.name}`);
      loadMembers();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleRemoveMember(m) {
    try {
      await apiFetch(`/api/groups/${activeGroup.id}/members/${m.id}`, { method: 'DELETE' });
      showToast(`Removed ${m.name}`);
      await Promise.all([loadMembers(), onRefreshGroups()]);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleRegenerateCode() {
    try {
      await apiFetch(`/api/groups/${activeGroup.id}/regenerate-code`, { method: 'POST' });
      showToast('Generated new invite code');
      await onRefreshGroups();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleUpdateSettings(patch) {
    try {
      await apiFetch(`/api/groups/${activeGroup.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      showToast('Group settings updated');
      await onRefreshGroups();
    } catch (err) {
      showToast(err.message);
    }
  }

  function copyText(text, label) {
    navigator.clipboard?.writeText(text).then(
      () => showToast(`${label} copied`),
      () => showToast(text)
    );
  }

  const tabs = [
    { id: 'mine', label: 'My Groups' },
    { id: 'join', label: 'Join' },
    { id: 'create', label: 'Start Group' },
    ...(isGroupAdmin
      ? [
          {
            id: 'manage',
            label: activeGroup.pending_count > 0 ? `Manage (${activeGroup.pending_count})` : 'Manage'
          }
        ]
      : [])
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-md max-h-[88dvh] flex flex-col bg-[#1A1714] border border-white/20 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 flex items-center justify-between border-b border-white/20 shrink-0">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F8F3EC]">Groups &amp; Invites</h2>
            <p className="text-[11px] text-[#B2A699]">
              Switch groups, join with a code, or start your own
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/5 text-[#CCC1B5] hover:text-[#F8F3EC] flex items-center justify-center text-sm"
          >
            ✕
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-4 pt-3 pb-2 flex gap-1.5 border-b border-white/15 shrink-0 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                tab === t.id
                  ? 'bg-[#D4943A]/28 text-[#F0C276] border border-[#E8B86D]/50'
                  : 'bg-[#141210] text-[#B2A699] border border-white/15'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin">
          {tab === 'mine' && (
            <>
              {groups.length === 0 ? (
                <div className="text-center py-6 space-y-3">
                  <p className="text-sm text-[#CCC1B5]">You haven&apos;t joined a group yet.</p>
                  <div className="flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTab('join')}
                      className="px-4 py-2 rounded-xl bg-[#D4943A] text-[#14110E] text-xs font-semibold"
                    >
                      Join with Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('create')}
                      className="px-4 py-2 rounded-xl bg-white/10 text-[#F8F3EC] text-xs font-semibold"
                    >
                      Start a Group
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {groups.map((g) => {
                    const isActive = activeGroup?.id === g.id;
                    return (
                      <div
                        key={g.id}
                        className={`p-3.5 rounded-xl border transition ${
                          isActive
                            ? 'bg-[#D4943A]/10 border-[#D8A256]/40'
                            : 'bg-[#141210] border-white/20'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectGroup(g.id);
                              onClose();
                            }}
                            className="text-left flex-1"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-[#F8F3EC]">{g.name}</span>
                              {g.role === 'admin' && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#D4943A]/28 text-[#F0C276] font-semibold">
                                  Admin
                                </span>
                              )}
                              {isActive && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">
                                  Active
                                </span>
                              )}
                            </div>
                            {g.description && (
                              <p className="text-xs text-[#B2A699] mt-1">{g.description}</p>
                            )}
                            <p className="text-[11px] text-[#9E9386] mt-1">
                              {g.member_count} {g.member_count === 1 ? 'member' : 'members'}
                            </p>
                          </button>

                          {!isActive ? (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectGroup(g.id);
                                onClose();
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#D4943A]/28 text-[#F0C276] text-xs font-semibold shrink-0"
                            >
                              Switch
                            </button>
                          ) : (
                            groups.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleLeaveGroup(g)}
                                className="px-2.5 py-1 rounded-lg bg-white/5 text-[#B2A699] hover:text-rose-300 text-[11px] shrink-0"
                              >
                                Leave
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {pendingGroups.length > 0 && (
                <div className="pt-2 border-t border-white/20 space-y-2">
                  <p className="text-[11px] uppercase tracking-wider text-[#B2A699] font-semibold">
                    Pending Requests
                  </p>
                  {pendingGroups.map((pg) => (
                    <div
                      key={pg.id}
                      className="p-3 rounded-xl bg-[#141210] border border-white/15 flex items-center justify-between"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#F8F3EC]">{pg.name}</p>
                        <p className="text-[11px] text-[#9E9386]">Waiting for admin approval</p>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-semibold">
                        Pending
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'join' && (
            <>
              <form onSubmit={handleJoinByCode} className="space-y-2.5 bg-[#141210] p-3.5 rounded-xl border border-white/20">
                <label className="block text-xs font-semibold text-[#F0C276]">
                  Have an Invite Code or Link?
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="e.g. WORD-4829"
                    className="flex-1 bg-[#24201C] border border-white/20 rounded-xl px-3 py-2 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/60 uppercase"
                  />
                  <button
                    type="submit"
                    disabled={busy || !inviteCode.trim()}
                    className="px-4 py-2 rounded-xl bg-gradient-to-br from-[#D4943A] to-[#B07322] text-[#14110E] text-xs font-semibold disabled:opacity-50"
                  >
                    Join
                  </button>
                </div>
              </form>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#CCC1B5]">Discoverable Groups</p>
                  <button
                    type="button"
                    onClick={() => loadDiscover(discoverQuery)}
                    className="text-[11px] text-[#F0C276]"
                  >
                    Refresh
                  </button>
                </div>
                <input
                  type="text"
                  value={discoverQuery}
                  onChange={(e) => {
                    setDiscoverQuery(e.target.value);
                    loadDiscover(e.target.value);
                  }}
                  placeholder="Search groups..."
                  className="w-full bg-[#141210] border border-white/20 rounded-xl px-3 py-2 text-xs text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none"
                />

                {loadingDiscover ? (
                  <p className="text-xs text-[#9E9386] text-center py-4">Searching...</p>
                ) : discoverList.length === 0 ? (
                  <p className="text-xs text-[#9E9386] text-center py-4">
                    No other discoverable groups right now. Use an invite code or start your own!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {discoverList.map((g) => (
                      <div
                        key={g.id}
                        className="p-3 rounded-xl bg-[#141210] border border-white/20 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#F8F3EC] truncate">{g.name}</p>
                          {g.description && (
                            <p className="text-xs text-[#B2A699] line-clamp-2">{g.description}</p>
                          )}
                          <p className="text-[11px] text-[#9E9386] mt-0.5">
                            {g.member_count} {g.member_count === 1 ? 'member' : 'members'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRequestDiscover(g)}
                          className="px-3 py-1.5 rounded-lg bg-[#D4943A]/28 border border-[#E8B86D]/45 text-[#F0C276] text-xs font-semibold shrink-0"
                        >
                          Request
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'create' && (
            <form onSubmit={handleCreateGroup} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#CCC1B5] mb-1">Group Name</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Thursday Morning Iron"
                  maxLength={60}
                  required
                  className="w-full bg-[#141210] border border-white/20 rounded-xl px-3.5 py-2.5 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#CCC1B5] mb-1">
                  Description (optional)
                </label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Weekly Scripture, prayer, and a good pour."
                  maxLength={240}
                  className="w-full bg-[#141210] border border-white/20 rounded-xl px-3.5 py-2 text-sm text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#CCC1B5] mb-1.5">
                  How Invite Codes Work
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewPolicy('invite_only')}
                    className={`p-2.5 rounded-xl border text-left transition ${
                      newPolicy === 'invite_only'
                        ? 'bg-[#D4943A]/15 border-[#D8A256]/40 text-[#F0C276]'
                        : 'bg-[#141210] border-white/20 text-[#B2A699]'
                    }`}
                  >
                    <p className="text-xs font-semibold">Instant Join</p>
                    <p className="text-[10px] opacity-80 mt-0.5">Anyone with code joins</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewPolicy('request_approval')}
                    className={`p-2.5 rounded-xl border text-left transition ${
                      newPolicy === 'request_approval'
                        ? 'bg-[#D4943A]/15 border-[#D8A256]/40 text-[#F0C276]'
                        : 'bg-[#141210] border-white/20 text-[#B2A699]'
                    }`}
                  >
                    <p className="text-xs font-semibold">Admin Approval</p>
                    <p className="text-[10px] opacity-80 mt-0.5">You approve requests</p>
                  </button>
                </div>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-[#141210] border border-white/20 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[#F8F3EC]">Discoverable Group</p>
                  <p className="text-[11px] text-[#9E9386]">
                    Allow others to find this group and request to join
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={newDiscoverable}
                  onChange={(e) => setNewDiscoverable(e.target.checked)}
                  className="accent-[#D4943A] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-[#141210] border border-white/20 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[#F8F3EC]">Show Pours Tab</p>
                  <p className="text-[11px] text-[#9E9386]">
                    Include Whiskeys &amp; Cocktails ratings for this group
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={newShowPours}
                  onChange={(e) => setNewShowPours(e.target.checked)}
                  className="accent-[#D4943A] w-4 h-4"
                />
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3 rounded-xl bg-gradient-to-br from-[#D4943A] to-[#B07322] text-[#14110E] text-sm font-semibold disabled:opacity-50"
              >
                {busy ? 'Creating...' : 'Create Group & Get Invite Code'}
              </button>
            </form>
          )}

          {tab === 'manage' && activeGroup && isGroupAdmin && (
            <div className="space-y-4">
              {/* Invite Code Box */}
              <div className="p-3.5 rounded-xl bg-[#141210] border border-[#E8B86D]/45 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F0C276]">Invite Code</span>
                  <button
                    type="button"
                    onClick={handleRegenerateCode}
                    className="text-[11px] text-[#B2A699] hover:text-[#F0C276]"
                  >
                    Regenerate
                  </button>
                </div>
                <div className="flex items-center justify-between bg-[#24201C] px-3 py-2 rounded-lg border border-white/15">
                  <span className="font-mono text-base font-bold tracking-wider text-[#F8F3EC]">
                    {activeGroup.invite_code}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText(activeGroup.invite_code, 'Invite code')}
                      className="px-2.5 py-1 rounded bg-white/10 text-[11px] text-[#F8F3EC] font-semibold"
                    >
                      Copy Code
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          `${window.location.origin}/?join=${activeGroup.invite_code}`,
                          'Invite link'
                        )
                      }
                      className="px-2.5 py-1 rounded bg-[#D4943A]/28 text-[11px] text-[#F0C276] font-semibold"
                    >
                      Copy Link
                    </button>
                  </div>
                </div>
              </div>

              {/* Group Title & Policies */}
              <div className="p-3.5 rounded-xl bg-[#141210] border border-white/20 space-y-3">
                <div>
                  <label className="block text-xs text-[#CCC1B5] mb-1">App Header / Group Title</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={editGroupName}
                      onChange={(e) => setEditGroupName(e.target.value)}
                      maxLength={60}
                      className="flex-1 bg-[#24201C] border border-white/20 rounded-lg px-2.5 py-1.5 text-xs text-[#F8F3EC] focus:outline-none focus:border-[#D8A256]/50"
                    />
                    <button
                      type="button"
                      disabled={
                        editGroupName.trim().length < 2 ||
                        editGroupName.trim() === activeGroup.name
                      }
                      onClick={() => handleUpdateSettings({ name: editGroupName.trim() })}
                      className="px-3 py-1.5 rounded-lg bg-[#D4943A]/28 border border-[#E8B86D]/45 text-xs font-semibold text-[#F0C276] disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#CCC1B5]">Code Join Policy</span>
                  <select
                    value={activeGroup.join_policy}
                    onChange={(e) => handleUpdateSettings({ join_policy: e.target.value })}
                    className="bg-[#24201C] border border-white/20 rounded-lg px-2.5 py-1 text-xs text-[#F8F3EC]"
                  >
                    <option value="invite_only">Instant Join with Code</option>
                    <option value="request_approval">Require Admin Approval</option>
                  </select>
                </div>
                <label className="flex items-center justify-between cursor-pointer pt-1">
                  <span className="text-xs text-[#CCC1B5]">Listed in Discoverable Groups</span>
                  <input
                    type="checkbox"
                    checked={Boolean(activeGroup.is_discoverable)}
                    onChange={(e) => handleUpdateSettings({ is_discoverable: e.target.checked })}
                    className="accent-[#D4943A] w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer pt-1">
                  <span className="text-xs text-[#CCC1B5]">Show Pours Tab (Whiskeys &amp; Cocktails)</span>
                  <input
                    type="checkbox"
                    checked={activeGroup.show_pours !== false}
                    onChange={(e) => handleUpdateSettings({ show_pours: e.target.checked })}
                    className="accent-[#D4943A] w-4 h-4"
                  />
                </label>
              </div>

              {/* Pending Join Requests */}
              {members.pending.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-amber-300">
                    Pending Requests ({members.pending.length})
                  </p>
                  {members.pending.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-xl bg-[#141210] border border-amber-500/25 flex items-center justify-between gap-2"
                    >
                      <span className="text-sm font-medium text-[#F8F3EC]">{m.name}</span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleApprove(m.id)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-semibold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecline(m.id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 text-xs font-semibold"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Active Group Members */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#CCC1B5]">
                  Members ({members.active.length})
                </p>
                {loadingMembers ? (
                  <p className="text-xs text-[#9E9386]">Loading members...</p>
                ) : (
                  members.active.map((m) => (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-xl bg-[#141210] border border-white/20 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-[#F8F3EC] truncate">
                          {m.name}
                        </span>
                        {m.role === 'admin' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#D4943A]/28 text-[#F0C276]">
                            Admin
                          </span>
                        )}
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleRole(m)}
                          className="px-2 py-1 rounded bg-white/5 text-[11px] text-[#CCC1B5] hover:text-[#F0C276]"
                        >
                          {m.role === 'admin' ? 'Demote' : 'Make Admin'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m)}
                          className="px-2 py-1 rounded bg-rose-500/10 text-[11px] text-rose-300"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
