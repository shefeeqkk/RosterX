// Adapted from web/js/authService.js for /v2/ isolated preview.
/**
 * RosterX Web UI v2 — Token-Only Authentication Service
 *
 * Security Contract:
 * - Never stores passwords or raw credentials in browser storage.
 * - "Remember Me" persists ONLY the JWT auth token in localStorage.
 * - When "Remember Me" is unchecked, the token lives only in sessionStorage.
 * - User profile metadata is kept in sessionStorage and rehydrated from GET /api/auth/me.
 */

import { API_BASE, BASE_PATH, STORAGE_KEYS } from './config.js';
import { OtpService } from './otpService.js';

export function getAuthToken() {
  try {
    return (
      sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN) ||
      localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN) ||
      ''
    );
  } catch (_) {
    return '';
  }
}

export function setAuthToken(token, remember = true) {
  try {
    if (!token) return;
    if (remember) {
      localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, token);
      sessionStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    } else {
      sessionStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, token);
      localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    }
  } catch (_) {}
}

export function getCachedSessionUser() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.SESSION_USER);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export function setCachedSessionUser(user) {
  try {
    if (user) {
      sessionStorage.setItem(STORAGE_KEYS.SESSION_USER, JSON.stringify(user));
    } else {
      sessionStorage.removeItem(STORAGE_KEYS.SESSION_USER);
    }
  } catch (_) {}
}

export function clearAuthSession() {
  try {
    localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    // Clean up any legacy root user blob if present only on explicit logout
    sessionStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    sessionStorage.removeItem(STORAGE_KEYS.SESSION_USER);
  } catch (_) {}
}

export async function login(identifier, password, remember = true) {
  const cleanId = String(identifier || '').trim().toLowerCase();
  const cleanPass = String(password || '');
  if (!cleanId || !cleanPass) {
    return { success: false, error: 'Username/email and password are required.' };
  }

  try {
    const resp = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: cleanId, password: cleanPass })
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data.success && data.token) {
      // Remember Me stores ONLY the token (never password or user PII in localStorage)
      setAuthToken(data.token, remember);
      if (data.user) setCachedSessionUser(data.user);
      return { success: true, user: data.user || null, token: data.token };
    }
    return { success: false, error: data.message || 'Invalid credentials.' };
  } catch (err) {
    return { success: false, error: `Could not reach server: ${err.message}` };
  }
}

export async function fetchCurrentUser() {
  const token = getAuthToken();
  if (!token) return null;
  try {
    const resp = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store'
    });
    if (resp.status === 401 || resp.status === 403) {
      clearAuthSession();
      return null;
    }
    const data = await resp.json().catch(() => null);
    const user = data?.user || (data?.username ? data : null);
    if (resp.ok && user) {
      setCachedSessionUser(user);
      return user;
    }
    return getCachedSessionUser();
  } catch (_) {
    return getCachedSessionUser();
  }
}

export async function requireAuth(requiredRole = 'any') {
  const token = getAuthToken();
  const hash = window.location.hash || '';
  if (!token) {
    window.location.replace(`${BASE_PATH}login.html?session_expired=1${hash}`);
    return null;
  }

  const user = await fetchCurrentUser();
  if (!user) {
    clearAuthSession();
    window.location.replace(`${BASE_PATH}login.html?session_expired=1${hash}`);
    return null;
  }

  const role = String(user.role || '').toLowerCase();
  if (requiredRole === 'admin' && role !== 'admin') {
    window.location.replace(`${BASE_PATH}user-portal.html${hash}`);
    return null;
  }
  return user;
}

export function logout() {
  clearAuthSession();
  window.location.href = `${BASE_PATH}login.html?logout=1`;
}

export async function requestPasswordResetOtp(identifier) {
  const cleanId = String(identifier || '').trim().toLowerCase();
  if (!cleanId) return { success: false, error: 'Enter your username or email address.' };
  return OtpService.requestOtp({ identifier: cleanId });
}

export async function resetPassword({ identifier, otp, newPassword }) {
  const cleanPass = String(newPassword || '').trim();
  if (cleanPass.length < 8) {
    return { success: false, error: 'New password must be at least 8 characters.' };
  }
  return OtpService.verifyAndReset({
    identifier: String(identifier || '').trim().toLowerCase(),
    otp: String(otp || '').trim(),
    newPin: cleanPass
  });
}

export function roleHomeUrl(user) {
  const role = String(user?.role || '').toLowerCase();
  return role === 'admin' ? `${BASE_PATH}index.html` : `${BASE_PATH}user-portal.html`;
}
