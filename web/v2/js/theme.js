// Adapted from web/js/themeController.js for /v2/ isolated preview.
/**
 * RosterX Web UI v2 — 3-State Theme Controller (light default | dark | system)
 * Syncs data-theme, .dark class, meta[name="theme-color"], and cross-tab storage.
 */

import { STORAGE_KEYS } from './config.js';

const THEME_COLORS = {
  light: '#F4F6FB',
  dark: '#0B1120'
};

export function getStoredTheme() {
  try {
    const v = localStorage.getItem(STORAGE_KEYS.THEME);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch (_) {}
  return 'light';
}

export function resolveEffectiveTheme(mode = getStoredTheme()) {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(mode = getStoredTheme()) {
  const effective = resolveEffectiveTheme(mode);
  const root = document.documentElement;
  root.setAttribute('data-theme', effective);
  root.setAttribute('data-theme-mode', mode);
  root.classList.toggle('dark', effective === 'dark');

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[effective]);

  const icon = mode === 'dark' ? 'ph-moon-stars' : mode === 'system' ? 'ph-desktop' : 'ph-sun';
  const label = mode === 'dark' ? 'Dark' : mode === 'system' ? 'Auto' : 'Light';
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    const iEl = btn.querySelector('i');
    if (iEl) iEl.className = `ph ${icon}`;
    const spanEl = btn.querySelector('[data-theme-label]');
    if (spanEl) spanEl.textContent = label;
    btn.setAttribute('aria-label', `Theme: ${label}. Click to switch.`);
    btn.setAttribute('title', `Theme: ${label} (click to switch)`);
  });

  window.dispatchEvent(new CustomEvent('rosterx:themechange', { detail: { mode, effective } }));
  return effective;
}

export function cycleTheme() {
  const current = getStoredTheme();
  const next = current === 'light' ? 'dark' : current === 'dark' ? 'system' : 'light';
  try {
    localStorage.setItem(STORAGE_KEYS.THEME, next);
  } catch (_) {}
  return applyTheme(next);
}

export function initTheme() {
  applyTheme(getStoredTheme());
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    if (btn.dataset.themeBound === '1') return;
    btn.dataset.themeBound = '1';
    btn.addEventListener('click', () => cycleTheme());
  });

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (getStoredTheme() === 'system') applyTheme('system');
    });
  }
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEYS.THEME) applyTheme(getStoredTheme());
  });
}
