import React, { useEffect, useState } from 'react';
import { apiFetch, setToken } from '../api.js';

export default function AuthScreen({ onAuthenticated, initialInviteCode = '' }) {
  const [mode, setMode] = useState(initialInviteCode ? 'register' : 'login'); // 'login' | 'register'
  const [profiles, setProfiles] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/users')
      .then((data) => {
        setProfiles(data.users || []);
        if (data.users?.length > 0) {
          setSelectedUserId(String(data.users[0].id));
        } else {
          setMode('register');
        }
      })
      .catch(() => {
        setError('Unable to reach server. Check your database connection.');
      });
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(pin)) {
      setError('Enter a 4-digit PIN.');
      return;
    }

    setLoading(true);
    try {
      const payload =
        mode === 'register'
          ? await apiFetch('/api/auth/register', {
              method: 'POST',
              body: JSON.stringify({
                name: name.trim(),
                pin,
                inviteCode: inviteCode.trim() || undefined
              })
            })
          : await apiFetch('/api/auth/login', {
              method: 'POST',
              body: JSON.stringify({ userId: Number(selectedUserId), pin })
            });

      setToken(payload.token);
      onAuthenticated(payload.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh w-full flex flex-col items-center justify-center px-5 py-8 bg-[#0F0E0D] relative overflow-hidden">
      <div className="ambient-glow fixed -top-32 left-1/2 -translate-x-1/2 w-[560px] h-[360px] pointer-events-none" />

      <div className="w-full max-w-sm relative z-10">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-14 h-14 rounded-2xl bg-[#D4943A]/15 border border-[#E8B86D]/45 text-[#F0C276] flex items-center justify-center mb-4">
            <svg viewBox="0 0 28 28" fill="none" className="w-8 h-8">
              <path d="M14 2.5V7M11.75 4.75H16.25" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M9.5 9.5H18.5L17.4 17.5C17.3 18.4 16.5 19 15.6 19H12.4C11.5 19 10.7 18.4 10.6 17.5L9.5 9.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M10.1 13.7C12.5 13.2 15.5 13.2 17.9 13.7L17.4 17.5C17.3 18.4 16.5 19 15.6 19H12.4C11.5 19 10.7 18.4 10.6 17.5L10.1 13.7Z" fill="currentColor" fillOpacity="0.34" />
              <path d="M4.5 22.8C7.5 21.7 10.8 21.9 14 23.8C17.2 21.9 20.5 21.7 23.5 22.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>
          <h1 className="font-display text-4xl font-semibold tracking-wide text-[#F8F3EC]">
            Whiskey &amp; the Word
          </h1>
          <p className="text-xs uppercase tracking-[0.14em] text-[#B2A699] mt-1.5">
            Notes · Scripture · Fellowship
          </p>
        </div>

        <div className="bg-[#24201C] border border-white/20 rounded-2xl p-5 shadow-2xl">
          {profiles.length > 0 && (
            <div className="grid grid-cols-2 gap-1 bg-[#141210] p-1 rounded-xl border border-white/15 mb-5">
              <button
                type="button"
                onClick={() => { setMode('login'); setError(''); }}
                className={`py-2 rounded-lg text-xs font-semibold transition ${
                  mode === 'login'
                    ? 'bg-[#D4943A]/28 text-[#F0C276] border border-[#E8B86D]/45'
                    : 'text-[#B2A699]'
                }`}
              >
                Pick Profile
              </button>
              <button
                type="button"
                onClick={() => { setMode('register'); setError(''); }}
                className={`py-2 rounded-lg text-xs font-semibold transition ${
                  mode === 'register'
                    ? 'bg-[#D4943A]/28 text-[#F0C276] border border-[#E8B86D]/45'
                    : 'text-[#B2A699]'
                }`}
              >
                New Member
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'login' && profiles.length > 0 ? (
              <div>
                <label className="block text-xs font-medium text-[#CCC1B5] mb-1.5">
                  Who&apos;s checking in?
                </label>
                <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto scrollbar-thin">
                  {profiles.map((p) => {
                    const active = String(p.id) === selectedUserId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedUserId(String(p.id))}
                        className={`px-3 py-2.5 rounded-xl text-sm font-medium border transition text-left truncate ${
                          active
                            ? 'bg-[#D4943A]/15 border-[#D8A256]/45 text-[#F0C276]'
                            : 'bg-[#141210] border-white/20 text-[#E4DDD3] hover:border-white/20'
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-medium text-[#CCC1B5] mb-1.5">
                    Your Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Caleb"
                    required
                    minLength={2}
                    maxLength={32}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#141210] border border-white/20 text-[#F8F3EC] placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/50"
                  />
                </div>
                <div>
                  <label htmlFor="reg-code" className="block text-xs font-medium text-[#CCC1B5] mb-1.5">
                    Group Invite Code <span className="text-[#9E9386]">(optional)</span>
                  </label>
                  <input
                    id="reg-code"
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="e.g. WORD-4829"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#141210] border border-white/20 text-sm text-[#F8F3EC] placeholder-[#9E9386] uppercase focus:outline-none focus:border-[#D8A256]/50"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="pin-input" className="block text-xs font-medium text-[#CCC1B5] mb-1.5">
                4-Digit PIN
              </label>
              <input
                id="pin-input"
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#141210] border border-white/20 text-[#F8F3EC] text-center tracking-[0.55em] text-lg placeholder-[#9E9386] focus:outline-none focus:border-[#D8A256]/50"
              />
            </div>

            {error && (
              <p className="text-xs text-[#E07A6A] text-center">{error}</p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl font-semibold text-sm text-[#16120E] bg-gradient-to-br from-[#E2A852] to-[#C68029] hover:brightness-105 active:scale-[0.98] transition disabled:opacity-60"
            >
              {loading ? 'Opening...' : mode === 'register' ? 'Create Profile' : 'Enter'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
