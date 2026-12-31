/**
 * RosterX Web UI v2 — Single Base-Path Configuration
 * Change BASE_PATH here (or let it auto-detect '/v2/' vs '/') on cutover so
 * zero per-file path edits are needed when promoting /v2/ to the root.
 */

const detectBasePath = () => {
  if (typeof window === 'undefined') return '/v2/';
  const p = window.location.pathname || '/';
  return p.startsWith('/v2/') || p === '/v2' ? '/v2/' : '/';
};

export const BASE_PATH = detectBasePath();
export const ASSETS_BASE = `${BASE_PATH}assets/`;
export const VENDOR_BASE = `${BASE_PATH}vendor/`;
export const API_BASE = '/api';
export const SW_PATH = `${BASE_PATH}sw.js`;
export const SW_SCOPE = BASE_PATH;
export const MANIFEST_PATH = `${BASE_PATH}manifest.webmanifest`;
export const APP_TIMEZONE = 'Asia/Kolkata';

export const STORAGE_KEYS = {
  AUTH_TOKEN: 'rosterx_auth_token',
  SESSION_USER: 'rosterx_session_user',
  THEME: 'rosterx_theme',
  SWIPE_ENABLED: 'rosterx_v2_swipe_enabled'
};
