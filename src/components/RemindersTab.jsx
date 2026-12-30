import React, { useEffect, useState } from 'react';
import { API_BASE, apiFetch } from '../api.js';
import { PLAN_SCHEDULE, getScheduleForDay } from '../lib/schedule.js';
import { subscribeToWebPush, unsubscribeFromWebPush } from '../lib/push.js';

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Phoenix',
  'UTC'
];

export default function RemindersTab({
  user,
  setUser,
  activeVerse,
  activeGroup,
  onOpenGroupsModal,
  onRefreshGroups,
  onLogout,
  showToast
}) {
  const initialSettings = user.reminder_times || {};
  const [settings, setSettings] = useState({
    morning: initialSettings.morning || '07:30',
    midday: initialSettings.midday || '12:30',
    evening: initialSettings.evening || '20:30',
    timezone: initialSettings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York',
    enabled: initialSettings.enabled !== false,
    current_day: initialSettings.current_day || 1
  });
  const [vapid, setVapid] = useState({ configured: false, publicKey: null });
  const [hasPush, setHasPush] = useState(Boolean(user.has_push));
  const [busyPush, setBusyPush] = useState(false);

  // Admin members panel state
  const [members, setMembers] = useState([]);
  const [resetPinTarget, setResetPinTarget] = useState(null);
  const [newMemberPin, setNewMemberPin] = useState('');

  // Account email & self-service delete state
  const [emailInput, setEmailInput] = useState(user.email || '');
  const [savingEmail, setSavingEmail] = useState(false);
  const [confirmDeleteMe, setConfirmDeleteMe] = useState(false);
  const [deletingMe, setDeletingMe] = useState(false);

  async function loadMembers() {
    if (!user.is_admin) return;
    try {
      const data = await apiFetch('/api/admin/users');
      setMembers(data.users || []);
    } catch {
      // Non-blocking
    }
  }

  useEffect(() => {
    apiFetch('/api/reminders/vapid-public-key')
      .then((data) => setVapid(data))
      .catch(() => {});
    loadMembers();
  }, [user.is_admin]);

  async function handleUnlockMember(member) {
    try {
      await apiFetch(`/api/admin/users/${member.id}/unlock`, { method: 'POST' });
      showToast(`Unlocked ${member.name}`);
      loadMembers();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleResetMemberPin(e) {
    e.preventDefault();
    if (!resetPinTarget || !/^\d{4}$/.test(newMemberPin)) {
      showToast('Enter a 4-digit PIN');
      return;
    }
    try {
      await apiFetch(`/api/admin/users/${resetPinTarget.id}/reset-pin`, {
        method: 'POST',
        body: JSON.stringify({ pin: newMemberPin })
      });
      showToast(`PIN reset for ${resetPinTarget.name}`);
      setResetPinTarget(null);
      setNewMemberPin('');
      loadMembers();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleToggleAdmin(member) {
    try {
      const next = !member.is_admin;
      await apiFetch(`/api/admin/users/${member.id}/admin`, {
        method: 'PATCH',
        body: JSON.stringify({ is_admin: next })
      });
      showToast(next ? `${member.name} is now an Admin` : `Removed Admin from ${member.name}`);
      loadMembers();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleDeleteMember(member) {
    try {
      await apiFetch(`/api/admin/users/${member.id}`, { method: 'DELETE' });
      showToast(`Removed ${member.name}`);
      loadMembers();
    } catch (err) {
      showToast(err.message);
    }
  }

  useEffect(() => {
    if (user.reminder_times) {
      setSettings((prev) => ({
        ...prev,
        ...user.reminder_times
      }));
    }
  }, [user.reminder_times]);

  async function saveSettings(next) {
    setSettings(next);
    try {
      const data = await apiFetch('/api/reminders/settings', {
        method: 'PUT',
        body: JSON.stringify(next)
      });
      setUser((prev) => ({ ...prev, reminder_times: data.reminder_times }));
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleEnablePush() {
    if (!vapid.configured || !vapid.publicKey) {
      showToast('Set VAPID keys on Railway to enable Web Push.');
      return;
    }
    setBusyPush(true);
    try {
      const subscription = await subscribeToWebPush(vapid.publicKey);
      await apiFetch('/api/reminders/subscribe', {
        method: 'POST',
        body: JSON.stringify({ subscription })
      });
      setHasPush(true);
      setUser((prev) => ({ ...prev, has_push: true }));
      showToast('Push notifications enabled!');
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusyPush(false);
    }
  }

  async function handleDisablePush() {
    setBusyPush(true);
    try {
      await unsubscribeFromWebPush();
      await apiFetch('/api/reminders/subscribe', { method: 'DELETE' });
      setHasPush(false);
      setUser((prev) => ({ ...prev, has_push: false }));
      showToast('Push notifications turned off');
    } catch (err) {
      showToast(err.message);
    } finally {
      setBusyPush(false);
    }
  }

  async function handleTestPush() {
    try {
      await apiFetch('/api/reminders/test', { method: 'POST' });
      showToast('Test notification sent!');
    } catch (err) {
      showToast(err.message);
    }
  }

  const plan = getScheduleForDay(settings.current_day);

  return (
    <div className="h-full overflow-y-auto px-4 py-3.5 pb-6 space-y-3.5 scrollbar-thin">
      {/* Current Plan Day */}
      <div className="bg-[#24201C] border border-white/20 rounded-2xl p-4 shadow-lg">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
            Current Plan Day
          </span>
          <span className="text-[11px] font-semibold text-[#F0C276] bg-[#D4943A]/15 border border-[#E8B86D]/45 px-2.5 py-0.5 rounded-full">
            {plan.reps}x today
          </span>
        </div>

        <p className="text-xs text-[#CCC1B5] mb-3">
          {activeVerse
            ? `Active verse: ${activeVerse.reference}`
            : 'Reminders follow your current day on the 7-day plan.'}
        </p>

        <div className="grid grid-cols-7 gap-1.5 mb-3">
          {PLAN_SCHEDULE.map((item) => (
            <button
              key={item.day}
              type="button"
              onClick={() => saveSettings({ ...settings, current_day: item.day })}
              className={`py-2 rounded-xl text-xs font-semibold border transition ${
                Number(settings.current_day) === item.day
                  ? 'bg-gradient-to-br from-[#E2A852] to-[#C68029] border-transparent text-[#16120E]'
                  : 'bg-[#141210] border-white/20 text-[#CCC1B5]'
              }`}
            >
              {item.day}
            </button>
          ))}
        </div>

        <div className="text-[11px] text-[#9E9386] space-y-0.5 pt-2.5 border-t border-white/15">
          <p><strong className="text-[#CCC1B5]">Days 1–2:</strong> Morning, Midday, Evening (3x)</p>
          <p><strong className="text-[#CCC1B5]">Days 3–4:</strong> Morning, Evening (2x)</p>
          <p><strong className="text-[#CCC1B5]">Days 5–7:</strong> Morning (1x)</p>
        </div>
      </div>

      {/* Reminder Times */}
      <div className="bg-[#24201C] border border-white/20 rounded-2xl p-4 shadow-lg">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
            Daily Reminder Times
          </span>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              className="sr-only peer"
              checked={settings.enabled}
              onChange={(e) => saveSettings({ ...settings, enabled: e.target.checked })}
            />
            <div className="w-11 h-6 bg-white/15 rounded-full peer peer-checked:bg-[#D4943A] transition after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-[#F2ECE4] peer-checked:after:bg-[#16120E] after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-5" />
          </label>
        </div>

        <div className="space-y-2.5">
          {['morning', 'midday', 'evening'].map((slot) => {
            const activeToday = plan.slots.includes(slot);
            const label = slot.charAt(0).toUpperCase() + slot.slice(1);
            return (
              <div
                key={slot}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#141210] border transition ${
                  activeToday
                    ? 'border-[#E8B86D]/50 opacity-100'
                    : 'border-white/15 opacity-45'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-[#F8F3EC]">{label}</p>
                  <p className={`text-[11px] ${activeToday ? 'text-[#F0C276]' : 'text-[#9E9386]'}`}>
                    {activeToday ? `Active on Day ${settings.current_day}` : `Resting on Day ${settings.current_day}`}
                  </p>
                </div>
                <input
                  type="time"
                  value={settings[slot]}
                  onChange={(e) => saveSettings({ ...settings, [slot]: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#24201C] border border-white/20 text-sm text-[#F8F3EC]"
                />
              </div>
            );
          })}
        </div>

        <div className="mt-3">
          <label className="block text-[11px] font-medium text-[#CCC1B5] mb-1">
            Timezone
          </label>
          <select
            value={settings.timezone}
            onChange={(e) => saveSettings({ ...settings, timezone: e.target.value })}
            className="w-full px-3 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC]"
          >
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>{tz}</option>
            ))}
          </select>
        </div>

        {/* Web Push Controls */}
        <div className="mt-4 pt-3.5 border-t border-white/15">
          <div className="flex items-center gap-2 text-xs text-[#CCC1B5] mb-3">
            <span
              className={`w-2 h-2 rounded-full ${
                hasPush ? 'bg-[#79A87D]' : vapid.configured ? 'bg-[#D4943A]' : 'bg-[#766C62]'
              }`}
            />
            {hasPush
              ? 'Subscribed to Web Push reminders'
              : vapid.configured
              ? 'Ready to enable Web Push alerts'
              : 'VAPID keys not set on server yet'}
          </div>

          <div className="flex gap-2">
            {hasPush ? (
              <>
                <button
                  type="button"
                  onClick={handleTestPush}
                  className="flex-1 py-2.5 rounded-xl text-xs font-semibold text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029] active:scale-[0.98] transition"
                >
                  Send Test Push
                </button>
                <button
                  type="button"
                  disabled={busyPush}
                  onClick={handleDisablePush}
                  className="px-4 py-2.5 rounded-xl text-xs font-medium border border-white/15 text-[#CCC1B5] hover:text-[#F8F3EC]"
                >
                  Disable
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busyPush}
                onClick={handleEnablePush}
                className="flex-1 py-2.5 rounded-xl text-xs font-semibold text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029] active:scale-[0.98] transition disabled:opacity-60"
              >
                {busyPush ? 'Enabling...' : 'Enable Web Push Notifications'}
              </button>
            )}
          </div>

          <p className="text-[11px] text-[#9E9386] mt-2.5 leading-relaxed">
            On iPhone, add this app to your Home Screen via Safari before enabling Web Push.
          </p>
        </div>
      </div>

      {/* Account Info */}
      <div className="bg-[#24201C] border border-white/20 rounded-2xl p-4 space-y-3 shadow-lg">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
              Account Info
            </p>
            <div className="flex items-center gap-2 mt-1">
              <p className="text-sm font-semibold text-[#F8F3EC]">{user.name}</p>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#F0C276] bg-[#D4943A]/15 border border-[#E8B86D]/45 px-1.5 py-0.5 rounded-full">
                {user.is_admin ? 'Admin' : 'Member'}
              </span>
            </div>
            {user.email && (
              <p className="text-xs text-[#CCC1B5] mt-0.5">{user.email}</p>
            )}
            {user.created_at && (
              <p className="text-[11px] text-[#9E9386] mt-0.5">
                Joined {new Date(user.created_at).toLocaleDateString()}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="px-3.5 py-1.5 rounded-xl text-xs font-medium border border-white/15 text-[#CCC1B5] hover:border-[#D8A256]/40 hover:text-[#F0C276]"
          >
            Sign Out
          </button>
        </div>

        {/* Add/Update Email */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingEmail(true);
            try {
              const data = await apiFetch('/api/me', {
                method: 'PATCH',
                body: JSON.stringify({ email: emailInput.trim() })
              });
              setUser(data.user);
              showToast('Email saved');
            } catch (err) {
              showToast(err.message);
            } finally {
              setSavingEmail(false);
            }
          }}
          className="flex gap-2 pt-2 border-t border-white/10"
        >
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="Add email for sign-in..."
            className="flex-1 px-3 py-1.5 rounded-xl bg-[#141210] border border-white/15 text-xs text-[#F8F3EC] placeholder-[#766C62] focus:outline-none focus:border-[#D8A256]/50"
          />
          <button
            type="submit"
            disabled={savingEmail || emailInput.trim() === (user.email || '')}
            className="px-3 py-1.5 rounded-xl bg-white/10 text-xs font-semibold text-[#F8F3EC] disabled:opacity-40"
          >
            {savingEmail ? 'Saving...' : 'Save Email'}
          </button>
        </form>

        {/* Delete Account (Play Store requirement) */}
        <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
          <a
            href={`${API_BASE}/privacy`}
            target="_blank"
            rel="noreferrer"
            className="text-[11px] text-[#9E9386] hover:text-[#F0C276] underline underline-offset-2"
          >
            Privacy Policy
          </a>
          {!confirmDeleteMe ? (
            <button
              type="button"
              onClick={() => setConfirmDeleteMe(true)}
              className="text-[11px] text-[#E07A6A] hover:underline"
            >
              Delete Account
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#E07A6A]">Delete permanently?</span>
              <button
                type="button"
                disabled={deletingMe}
                onClick={async () => {
                  setDeletingMe(true);
                  try {
                    await apiFetch('/api/me', { method: 'DELETE' });
                    showToast('Account deleted');
                    onLogout();
                  } catch (err) {
                    showToast(err.message);
                    setDeletingMe(false);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-[#E07A6A] text-[11px] font-semibold"
              >
                {deletingMe ? 'Deleting...' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteMe(false)}
                className="text-[11px] text-[#9E9386]"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Group Invite Code & Link (for Group Admins) */}
      {activeGroup && activeGroup.role === 'admin' && activeGroup.invite_code && (
        <div className="bg-[#24201C] border border-[#E8B86D]/40 rounded-2xl p-4 shadow-lg space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
                Group Invite · {activeGroup.name}
              </span>
              {activeGroup.pending_count > 0 && (
                <p className="text-[11px] text-amber-300 mt-0.5">
                  {activeGroup.pending_count} pending join request(s)
                </p>
              )}
            </div>
            {onOpenGroupsModal && (
              <button
                type="button"
                onClick={onOpenGroupsModal}
                className="text-xs font-semibold text-[#F0C276] hover:underline"
              >
                Manage Group
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 bg-[#141210] px-3 py-2.5 rounded-xl border border-white/15">
            <span className="font-mono text-base font-bold tracking-wider text-[#F8F3EC]">
              {activeGroup.invite_code}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(activeGroup.invite_code).then(
                    () => showToast('Invite code copied'),
                    () => showToast(activeGroup.invite_code)
                  );
                }}
                className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] font-semibold text-[#F8F3EC]"
              >
                Copy Code
              </button>
              <button
                type="button"
                onClick={() => {
                  const link = `${window.location.origin}/?join=${activeGroup.invite_code}`;
                  navigator.clipboard?.writeText(link).then(
                    () => showToast('Invite link copied'),
                    () => showToast(link)
                  );
                }}
                className="px-2.5 py-1 rounded-lg bg-[#D4943A]/20 border border-[#D8A256]/35 text-[11px] font-semibold text-[#F0C276]"
              >
                Copy Link
              </button>
            </div>
          </div>

          {onRefreshGroups && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(`/api/groups/${activeGroup.id}/regenerate-code`, { method: 'POST' });
                    showToast('Generated new invite code');
                    onRefreshGroups();
                  } catch (err) {
                    showToast(err.message);
                  }
                }}
                className="text-[11px] text-[#9E9386] hover:text-[#F0C276]"
              >
                Regenerate Code
              </button>
            </div>
          )}
        </div>
      )}

      {/* Admin: Group Members Overview */}
      {user.is_admin && (
        <div className="bg-[#24201C] border border-[#E8B86D]/40 rounded-2xl p-4 shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F0C276]">
              Group Members ({members.length})
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#F0C276] bg-[#D4943A]/15 border border-[#E8B86D]/45 px-1.5 py-0.5 rounded-full">
              Admin
            </span>
          </div>

          <div className="space-y-2">
            {members.map((m) => (
              <div
                key={m.id}
                className="px-3 py-2.5 rounded-xl bg-[#141210] border border-white/15 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-[#F8F3EC] truncate">{m.name}</span>
                    {m.is_admin && (
                      <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#D4943A]/15 text-[#F0C276]">
                        Admin
                      </span>
                    )}
                    {m.is_locked && (
                      <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#E07A6A]/20 text-[#E07A6A]">
                        Locked
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[#CCC1B5] shrink-0">
                    Day {m.reminder_times?.current_day || 1}/7
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[#9E9386]">
                  <span>
                    Joined {new Date(m.created_at).toLocaleDateString()} · {m.has_push ? 'Push ON' : 'Push off'}
                  </span>
                  <div className="flex items-center gap-2">
                    {m.is_locked && (
                      <button
                        type="button"
                        onClick={() => handleUnlockMember(m)}
                        className="text-[#F0C276] hover:underline"
                      >
                        Unlock
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setResetPinTarget(m);
                        setNewMemberPin('');
                      }}
                      className="text-[#CCC1B5] hover:text-[#F0C276]"
                    >
                      Reset PIN
                    </button>
                    {m.id !== user.id && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggleAdmin(m)}
                          className="text-[#F0C276] hover:underline"
                        >
                          {m.is_admin ? 'Remove Admin' : 'Make Admin'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMember(m)}
                          className="text-[#9E9386] hover:text-[#E07A6A]"
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {resetPinTarget && (
            <form onSubmit={handleResetMemberPin} className="mt-3 pt-3 border-t border-white/20 space-y-2">
              <p className="text-xs text-[#CCC1B5]">
                Set a new 4-digit PIN for <strong className="text-[#F8F3EC]">{resetPinTarget.name}</strong>:
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={newMemberPin}
                  onChange={(e) => setNewMemberPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="1234"
                  className="w-28 px-3 py-1.5 rounded-lg bg-[#0F0E0D] border border-white/20 text-sm text-center tracking-[0.35em] text-[#F8F3EC]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029]"
                >
                  Save PIN
                </button>
                <button
                  type="button"
                  onClick={() => setResetPinTarget(null)}
                  className="px-2.5 py-1.5 rounded-lg text-xs text-[#9E9386]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
