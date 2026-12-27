import React, { useEffect, useRef, useState } from 'react';
import { apiFetch, getToken, setToken } from './api.js';
import AuthScreen from './components/AuthScreen.jsx';
import NotesTab from './components/NotesTab.jsx';
import MemorizeTab from './components/MemorizeTab.jsx';
import PoursTab from './components/PoursTab.jsx';
import RemindersTab from './components/RemindersTab.jsx';

const SUBTITLES = {
  notes: 'Notes & Group Prayer',
  memorize: 'Scripture Memory',
  pours: 'Whiskeys & Cocktails',
  reminders: 'Reminders & Accounts'
};

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(Boolean(getToken()));
  const [activeTab, setActiveTab] = useState(
    window.location.hash === '#memorize' ? 'memorize' : 'notes'
  );
  const [activeVerse, setActiveVerse] = useState(null);
  const [toast, setToast] = useState('');
  const toastTimer = useRef(null);

  function showToast(msg) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2500);
  }

  useEffect(() => {
    if (!getToken()) {
      setBooting(false);
      return;
    }
    apiFetch('/api/me')
      .then((data) => setUser(data.user))
      .catch(() => setToken(null))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handler = (event) => {
      if (event.data?.type === 'OPEN_TAB' && event.data.tab) {
        setActiveTab(event.data.tab);
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, []);

  async function handleSelectDay(day) {
    const nextSettings = {
      ...(user.reminder_times || {}),
      current_day: day
    };
    setUser((prev) => ({ ...prev, reminder_times: nextSettings }));
    try {
      const data = await apiFetch('/api/reminders/settings', {
        method: 'PUT',
        body: JSON.stringify(nextSettings)
      });
      setUser((prev) => ({ ...prev, reminder_times: data.reminder_times }));
      showToast(`Set to Day ${day}`);
    } catch (err) {
      showToast(err.message);
    }
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
  }

  if (booting) {
    return (
      <div className="h-dvh flex items-center justify-center bg-[#121110] text-[#E8B86D] font-display text-2xl">
        Whiskey &amp; the Word
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  const currentDay = user.reminder_times?.current_day || 1;

  return (
    <div className="relative h-dvh w-full bg-[#121110] overflow-hidden">
      <div className="ambient-glow fixed -top-28 left-1/2 -translate-x-1/2 w-[560px] h-[340px] pointer-events-none" />

      <div className="relative z-10 flex flex-col h-full max-w-[520px] mx-auto bg-gradient-to-b from-[#181512]/80 to-[#121110]/95 sm:border-x sm:border-white/10">
        {/* Header */}
        <header className="pt-safe px-4 pb-3 flex items-center justify-between border-b border-white/10 bg-[#121110]/85 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#D4943A]/15 border border-[#D8A256]/30 text-[#E8B86D] flex items-center justify-center shrink-0">
              <svg viewBox="0 0 28 28" fill="none" className="w-5 h-5">
                <path d="M14 2.5V7M11.75 4.75H16.25" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M9.5 9.5H18.5L17.4 17.5C17.3 18.4 16.5 19 15.6 19H12.4C11.5 19 10.7 18.4 10.6 17.5L9.5 9.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                <path d="M10.1 13.7C12.5 13.2 15.5 13.2 17.9 13.7L17.4 17.5C17.3 18.4 16.5 19 15.6 19H12.4C11.5 19 10.7 18.4 10.6 17.5L10.1 13.7Z" fill="currentColor" fillOpacity="0.34" />
                <path d="M4.5 22.8C7.5 21.7 10.8 21.9 14 23.8C17.2 21.9 20.5 21.7 23.5 22.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </div>
            <div>
              <h1 className="font-display text-2xl font-semibold leading-none text-[#F2ECE4]">
                Whiskey &amp; the Word
              </h1>
              <p className="text-[11px] uppercase tracking-[0.08em] text-[#766C62] mt-0.5">
                {SUBTITLES[activeTab]}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('reminders')}
            className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#D4943A]/15 border border-[#D8A256]/30 text-[#E8B86D]"
          >
            Day {currentDay}/7
          </button>
        </header>

        {/* Active View */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeTab === 'notes' && (
            <NotesTab user={user} showToast={showToast} />
          )}
          {activeTab === 'memorize' && (
            <MemorizeTab
              user={user}
              currentDay={currentDay}
              onSelectDay={handleSelectDay}
              onVerseChange={setActiveVerse}
              showToast={showToast}
            />
          )}
          {activeTab === 'pours' && (
            <PoursTab user={user} showToast={showToast} />
          )}
          {activeTab === 'reminders' && (
            <RemindersTab
              user={user}
              setUser={setUser}
              activeVerse={activeVerse}
              onLogout={handleLogout}
              showToast={showToast}
            />
          )}
        </main>

        {/* Bottom 4-Tab Nav */}
        <nav className="pb-safe grid grid-cols-4 h-[68px] bg-[#121110]/95 border-t border-white/10 backdrop-blur-md shrink-0">
          {[
            {
              id: 'notes',
              label: 'Notes',
              icon: (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              )
            },
            {
              id: 'memorize',
              label: 'Memorize',
              icon: (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                  <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                </svg>
              )
            },
            {
              id: 'pours',
              label: 'Pours',
              icon: (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                  <path d="M6 5h12l-1.3 12.2a2 2 0 0 1-2 1.8H9.3a2 2 0 0 1-2-1.8L6 5z" />
                  <path d="M7 12h10" />
                </svg>
              )
            },
            {
              id: 'reminders',
              label: 'Settings',
              icon: (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              )
            }
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
                  active ? 'text-[#E8B86D]' : 'text-[#766C62]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 w-9 h-0.5 bg-[#E8B86D] rounded-b" />
                )}
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Toast */}
      {toast && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-20 z-50 px-4 py-2 rounded-full bg-[#2B241D] border border-[#D8A256]/40 text-xs font-medium text-[#F2ECE4] shadow-2xl whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
