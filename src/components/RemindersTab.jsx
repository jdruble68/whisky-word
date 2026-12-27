import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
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

export default function RemindersTab({ user, setUser, activeVerse, onLogout, showToast }) {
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

  useEffect(() => {
    apiFetch('/api/reminders/vapid-public-key')
      .then((data) => setVapid(data))
      .catch(() => {});
  }, []);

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
      <div className="bg-[#1F1B18] border border-white/10 rounded-2xl p-4 shadow-lg">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#E8B86D]">
            Current Plan Day
          </span>
          <span className="text-[11px] font-semibold text-[#E8B86D] bg-[#D4943A]/15 border border-[#D8A256]/30 px-2.5 py-0.5 rounded-full">
            {plan.reps}x today
          </span>
        </div>

        <p className="text-xs text-[#ABA094] mb-3">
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
                  : 'bg-[#161412] border-white/10 text-[#ABA094]'
              }`}
            >
              {item.day}
            </button>
          ))}
        </div>

        <div className="text-[11px] text-[#766C62] space-y-0.5 pt-2.5 border-t border-white/5">
          <p><strong className="text-[#ABA094]">Days 1–2:</strong> Morning, Midday, Evening (3x)</p>
          <p><strong className="text-[#ABA094]">Days 3–4:</strong> Morning, Evening (2x)</p>
          <p><strong className="text-[#ABA094]">Days 5–7:</strong> Morning (1x)</p>
        </div>
      </div>

      {/* Reminder Times */}
      <div className="bg-[#1F1B18] border border-white/10 rounded-2xl p-4 shadow-lg">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#E8B86D]">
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
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#161412] border transition ${
                  activeToday
                    ? 'border-[#D8A256]/35 opacity-100'
                    : 'border-white/5 opacity-45'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-[#F2ECE4]">{label}</p>
                  <p className={`text-[11px] ${activeToday ? 'text-[#E8B86D]' : 'text-[#766C62]'}`}>
                    {activeToday ? `Active on Day ${settings.current_day}` : `Resting on Day ${settings.current_day}`}
                  </p>
                </div>
                <input
                  type="time"
                  value={settings[slot]}
                  onChange={(e) => saveSettings({ ...settings, [slot]: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1F1B18] border border-white/10 text-sm text-[#F2ECE4]"
                />
              </div>
            );
          })}
        </div>

        <div className="mt-3">
          <label className="block text-[11px] font-medium text-[#ABA094] mb-1">
            Timezone
          </label>
          <select
            value={settings.timezone}
            onChange={(e) => saveSettings({ ...settings, timezone: e.target.value })}
            className="w-full px-3 py-2 rounded-xl bg-[#161412] border border-white/10 text-sm text-[#F2ECE4]"
          >
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>{tz}</option>
            ))}
          </select>
        </div>

        {/* Web Push Controls */}
        <div className="mt-4 pt-3.5 border-t border-white/5">
          <div className="flex items-center gap-2 text-xs text-[#ABA094] mb-3">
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
                  className="px-4 py-2.5 rounded-xl text-xs font-medium border border-white/15 text-[#ABA094] hover:text-[#F2ECE4]"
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

          <p className="text-[11px] text-[#766C62] mt-2.5 leading-relaxed">
            On iPhone, add this app to your Home Screen via Safari before enabling Web Push.
          </p>
        </div>
      </div>

      {/* Profile / Sign out */}
      <div className="bg-[#1F1B18] border border-white/10 rounded-2xl p-4 flex items-center justify-between">
        <div>
          <p className="text-xs text-[#766C62]">Signed in as</p>
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-[#F2ECE4]">{user.name}</p>
            {user.is_admin && (
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#E8B86D] bg-[#D4943A]/15 border border-[#D8A256]/30 px-1.5 py-0.5 rounded-full">
                Admin
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="px-3.5 py-1.5 rounded-xl text-xs font-medium border border-white/15 text-[#ABA094] hover:border-[#D8A256]/40 hover:text-[#E8B86D]"
        >
          Switch Profile
        </button>
      </div>
    </div>
  );
}
