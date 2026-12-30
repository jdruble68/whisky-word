const TOKEN_KEY = 'whiskey_word_token';
const GROUP_KEY = 'whiskey_word_group_id';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getActiveGroupId() {
  const val = localStorage.getItem(GROUP_KEY);
  return val ? Number(val) : null;
}

export function setActiveGroupId(groupId) {
  if (groupId) {
    localStorage.setItem(GROUP_KEY, String(groupId));
  } else {
    localStorage.removeItem(GROUP_KEY);
  }
}

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const groupId = getActiveGroupId();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (groupId) {
    headers['X-Group-Id'] = String(groupId);
  }

  const url = path.startsWith('/') ? `${API_BASE}${path}` : path;
  const res = await fetch(url, {
    ...options,
    headers
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}
