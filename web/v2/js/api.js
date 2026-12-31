/**
 * RosterX Web UI v2 — Authenticated Fetch Client
 * All API calls bypass the service worker cache (cache: 'no-store').
 */

import { API_BASE, BASE_PATH } from './config.js';
import { getAuthToken, clearAuthSession } from './auth.js';

export async function apiRequest(path, { method = 'GET', body = null, auth = true, timeoutMs = 15000 } = {}) {
  const url = path.startsWith('/api/') ? path : `${API_BASE}${path.startsWith('/') ? '' : '/'}${path}`;
  const headers = { Accept: 'application/json' };

  if (body !== null) {
    headers['Content-Type'] = 'application/json';
  }
  if (auth) {
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const resp = await fetch(url, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: controller?.signal
    });

    if (auth && resp.status === 401 && !window.location.pathname.endsWith('login.html')) {
      clearAuthSession();
      window.location.replace(`${BASE_PATH}login.html?session_expired=1`);
      return { ok: false, status: 401, data: null, error: 'Session expired' };
    }

    const contentType = resp.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await resp.json().catch(() => null)
      : await resp.text().catch(() => null);

    if (!resp.ok) {
      const msg = (data && typeof data === 'object' && (data.message || data.error)) || `Request failed (${resp.status})`;
      return { ok: false, status: resp.status, data, error: msg };
    }
    return { ok: true, status: resp.status, data, error: null };
  } catch (err) {
    const msg = err?.name === 'AbortError' ? 'Request timed out' : (err?.message || 'Network unavailable');
    return { ok: false, status: 0, data: null, error: msg };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const apiGet = (path, opts = {}) => apiRequest(path, { ...opts, method: 'GET' });
export const apiPost = (path, body, opts = {}) => apiRequest(path, { ...opts, method: 'POST', body });
export const apiDelete = (path, opts = {}) => apiRequest(path, { ...opts, method: 'DELETE' });

/**
 * Public minimal up/down health probe for the login brand panel.
 * Deliberately calls GET /api/health (zero host, cluster, database, or version leakage).
 */
export async function checkPublicHealth() {
  const res = await apiGet('/api/health', { auth: false, timeoutMs: 8000 });
  return Boolean(res.ok && res.data && res.data.status === 'ok');
}
