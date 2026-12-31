/**
 * RosterX Web UI v2 — Shared UI, Motion AI, Skeleton & PWA Shell Utilities
 */

import { MANIFEST_PATH, STORAGE_KEYS, SW_PATH, SW_SCOPE } from './config.js';
import { getIstNow } from './dateUtils.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function initialsOf(name) {
  const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'RX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function formatIstTimestamp(ts) {
  if (!ts) return 'Unavailable';
  const d = typeof ts === 'number' ? new Date(ts < 1e12 ? ts * 1000 : ts) : new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Unavailable';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d) + ' IST';
  } catch (_) {
    return d.toISOString();
  }
}

export function todayIstIso() {
  const d = getIstNow();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function shiftCategory(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return 'empty';
  if (c.startsWith('SW')) return 'SW';
  if (c === 'FS' || c === 'FG' || c === 'G' || c === 'SG' || c === 'SS' || c === 'NS' || c === 'OFF' || c === 'L') return c;
  return 'SW';
}

export function shiftBadgeHtml(code, extraClass = '') {
  const raw = String(code || '').trim().toUpperCase();
  if (!raw) return `<span class="text-subtle text-xs">—</span>`;
  const cat = shiftCategory(raw);
  return `<span class="rx-shift-badge rx-shift-${cat} ${extraClass}">${escapeHtml(raw)}</span>`;
}

export const SHIFT_TIMINGS = {
  FS:  { label: 'First Shift',         start: '07:30', end: '16:30', startMin: 450,  endMin: 990 },
  FG:  { label: 'First General Shift', start: '08:30', end: '17:30', startMin: 510,  endMin: 1050 },
  G:   { label: 'General Shift',       start: '09:30', end: '18:30', startMin: 570,  endMin: 1110 },
  SG:  { label: 'Second General',      start: '11:00', end: '20:00', startMin: 660,  endMin: 1200 },
  SS:  { label: 'Second Shift',        start: '13:00', end: '22:00', startMin: 780,  endMin: 1320 },
  NS:  { label: 'Night Shift',         start: '21:00', end: '07:30', startMin: 1260, endMin: 450 }
};

export function isWorkingShift(code) {
  const c = String(code || '').trim().toUpperCase();
  return Boolean(SHIFT_TIMINGS[c]);
}

/* ── Toast Stack ────────────────────────────────────────────────────────── */
function ensureToastStack() {
  let stack = document.getElementById('rxToastStack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'rxToastStack';
    stack.className = 'rx-toast-stack no-print';
    stack.setAttribute('aria-live', 'polite');
    stack.setAttribute('role', 'status');
    document.body.appendChild(stack);
  }
  return stack;
}

export function showToast(message, type = 'info', duration = 3600) {
  const stack = ensureToastStack();
  const iconMap = {
    success: 'ph-check-circle',
    error: 'ph-warning-circle',
    warning: 'ph-warning',
    info: 'ph-info'
  };
  const colorMap = {
    success: 'var(--rx-success)',
    error: 'var(--rx-danger)',
    warning: 'var(--rx-warning)',
    info: 'var(--rx-primary-text)'
  };
  const toast = document.createElement('div');
  toast.className = `rx-toast is-${type}`;
  toast.innerHTML = `
    <i class="ph ${iconMap[type] || iconMap.info}" style="font-size:1.15rem;color:${colorMap[type] || colorMap.info};flex-shrink:0;" aria-hidden="true"></i>
    <span class="flex-1 min-w-0">${escapeHtml(message)}</span>
  `;
  stack.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 180ms ease';
    setTimeout(() => toast.remove(), 200);
  }, duration);
}

/* ── Accessible Modal / Bottom Sheet ────────────────────────────────────── */
export function openModal({ id = 'rxModal', title, subtitle = '', bodyHtml, footerHtml = '', wide = false, onClose = null }) {
  closeModal(id);
  const previousFocus = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.id = id;
  backdrop.className = 'rx-modal-backdrop no-print';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', title || 'Dialog');
  backdrop.innerHTML = `
    <div class="rx-modal ${wide ? 'is-wide' : ''}">
      <div class="rx-modal-head">
        <div class="min-w-0">
          <h2 class="rx-modal-title">${escapeHtml(title)}</h2>
          ${subtitle ? `<p class="text-xs text-muted mt-1">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="rx-btn rx-btn-icon rx-pressable" data-rx-modal-close aria-label="Close dialog">
          <i class="ph ph-x" aria-hidden="true"></i>
        </button>
      </div>
      <div class="rx-modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="rx-modal-foot">${footerHtml}</div>` : ''}
    </div>
  `;

  const doClose = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (previousFocus && typeof previousFocus.focus === 'function') {
      try { previousFocus.focus(); } catch (_) {}
    }
    if (typeof onClose === 'function') onClose();
  };

  const onKey = (e) => {
    if (e.key === 'Escape') doClose();
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) doClose();
  });
  backdrop.querySelectorAll('[data-rx-modal-close]').forEach((btn) => btn.addEventListener('click', doClose));
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);

  const firstFocusable = backdrop.querySelector('input:not([type="hidden"]), select, textarea, button:not([data-rx-modal-close])');
  setTimeout(() => { try { (firstFocusable || backdrop.querySelector('[data-rx-modal-close]'))?.focus(); } catch (_) {} }, 30);

  return { el: backdrop, close: doClose };
}

export function closeModal(id = 'rxModal') {
  document.getElementById(id)?.remove();
}

/* ── Accessible Skeleton Shimmer Helpers ────────────────────────────────── */
export function announceStatus(el, text) {
  if (!el) return;
  el.textContent = el.textContent === text ? `${text}\u00A0` : text;
}

export function skeletonRowsHtml(count = 4) {
  return `<div class="flex flex-col gap-2" aria-hidden="true">${Array.from({ length: count })
    .map(() => `<span class="rx-skeleton-bar" style="height:36px;border-radius:10px;"></span>`)
    .join('')}</div>`;
}

export function emptyStateHtml({ icon = 'ph-tray', title = 'No data available', subtitle = '', actionHtml = '' }) {
  return `
    <div class="rx-empty-state">
      <i class="ph ${escapeHtml(icon)}" aria-hidden="true"></i>
      <div class="rx-empty-state-title">${escapeHtml(title)}</div>
      ${subtitle ? `<p class="rx-empty-state-sub">${escapeHtml(subtitle)}</p>` : ''}
      ${actionHtml ? `<div class="mt-2">${actionHtml}</div>` : ''}
    </div>
  `;
}

/* ── Motion AI Animated KPI Counter & Ring ──────────────────────────────── */
export function animateCounter(el, target, { suffix = '', decimals = 0, duration = 420 } = {}) {
  if (!el) return;
  const numeric = Number(target);
  if (!Number.isFinite(numeric)) {
    el.textContent = '—';
    return;
  }
  const format = (v) => `${decimals > 0 ? v.toFixed(decimals) : Math.round(v)}${suffix}`;
  if (prefersReducedMotion()) {
    el.textContent = format(numeric);
    return;
  }
  // Use Motion One if available for crisp deceleration curve
  if (window.Motion && typeof window.Motion.animate === 'function') {
    const startVal = Number(el.dataset.lastValue || 0);
    el.dataset.lastValue = String(numeric);
    window.Motion.animate(startVal, numeric, {
      duration: duration / 1000,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => { el.textContent = format(latest); }
    });
    return;
  }
  el.textContent = format(numeric);
}

export function kpiRingSvg(pct) {
  const safe = Number.isFinite(Number(pct)) ? Math.max(0, Math.min(100, Number(pct))) : 0;
  const r = 17;
  const c = 2 * Math.PI * r;
  const offset = c - (safe / 100) * c;
  return `
    <svg class="rx-kpi-ring" viewBox="0 0 44 44" aria-hidden="true">
      <circle class="rx-kpi-ring-track" cx="22" cy="22" r="${r}"></circle>
      <circle class="rx-kpi-ring-fill" cx="22" cy="22" r="${r}"
        stroke-dasharray="${c.toFixed(1)}"
        stroke-dashoffset="${offset.toFixed(1)}"
        transform="rotate(-90 22 22)"></circle>
      <text x="22" y="25" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--rx-text)">${Number.isFinite(Number(pct)) ? `${Math.round(safe)}%` : '—'}</text>
    </svg>
  `;
}

/* ── Sliding Active Pill for Sidebar Nav ────────────────────────────────── */
export function updateSidebarActivePill(listEl, activeBtn) {
  if (!listEl || !activeBtn) return;
  let pill = listEl.querySelector('.rx-nav-active-pill');
  if (!pill) {
    pill = document.createElement('div');
    pill.className = 'rx-nav-active-pill';
    pill.setAttribute('aria-hidden', 'true');
    listEl.prepend(pill);
    listEl.classList.add('has-pill');
  }
  const top = activeBtn.offsetTop;
  const height = activeBtn.offsetHeight;
  pill.style.height = `${height}px`;
  pill.style.transform = `translateY(${top}px)`;
  pill.classList.add('is-ready');
}

/* ── Service Worker & PWA Helpers ───────────────────────────────────────── */
export function registerV2ServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(SW_PATH, { scope: SW_SCOPE }).catch(() => {
      // Non-fatal in preview or restricted origins
    });
  });
}

let deferredInstallPrompt = null;
export function initPwaInstallBanner(containerEl) {
  if (!containerEl) return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    containerEl.innerHTML = `
      <div class="rx-banner is-install no-print">
        <div class="flex items-center gap-2 min-w-0">
          <i class="ph ph-download-simple" aria-hidden="true"></i>
          <span class="truncate">Install RosterX for faster mobile access &amp; offline shell support.</span>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" class="rx-btn rx-btn-primary rx-btn-sm rx-pressable" id="rxBtnInstallPwa">Install</button>
          <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" id="rxBtnDismissPwa" aria-label="Dismiss install banner">Later</button>
        </div>
      </div>
    `;
    containerEl.classList.remove('hidden');
    containerEl.querySelector('#rxBtnInstallPwa')?.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice.catch(() => {});
      deferredInstallPrompt = null;
      containerEl.classList.add('hidden');
    });
    containerEl.querySelector('#rxBtnDismissPwa')?.addEventListener('click', () => {
      containerEl.classList.add('hidden');
    });
  });
}

export function initOfflineBanner(containerEl) {
  if (!containerEl) return;
  const render = () => {
    if (navigator.onLine) {
      containerEl.classList.add('hidden');
      containerEl.innerHTML = '';
    } else {
      containerEl.innerHTML = `
        <div class="rx-banner is-offline no-print" role="status">
          <div class="flex items-center gap-2">
            <i class="ph ph-wifi-slash" aria-hidden="true"></i>
            <span>Offline — showing cached shell. Live roster data will resume when reconnected.</span>
          </div>
        </div>
      `;
      containerEl.classList.remove('hidden');
    }
  };
  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  render();
}

/* ── Optional Edge-Safe Swipe Tab Switching (Tapping dock is primary!) ──── */
export function isSwipeEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEYS.SWIPE_ENABLED) === '1';
  } catch (_) {
    return false;
  }
}

export function setSwipeEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_KEYS.SWIPE_ENABLED, enabled ? '1' : '0');
  } catch (_) {}
}

export function attachOptionalSwipeTabs({ container, tabs, getActiveTab, onSwitch, rosterTabId = 'matrix' }) {
  if (!container) return;
  let startX = 0;
  let startY = 0;
  let tracking = false;

  container.addEventListener('touchstart', (e) => {
    if (!isSwipeEnabled() || e.touches.length !== 1) return;
    if (getActiveTab() === rosterTabId) return; // Never fight horizontal 31-day table scroll
    if (e.target.closest('input, textarea, select, .rx-table-wrap, [role="dialog"]')) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    tracking = true;
  }, { passive: true });

  container.addEventListener('touchend', (e) => {
    if (!tracking || !isSwipeEnabled()) return;
    tracking = false;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const idx = tabs.findIndex((t) => t.id === getActiveTab());
    if (idx < 0) return;
    if (dx < 0 && idx < tabs.length - 1) onSwitch(tabs[idx + 1].id);
    else if (dx > 0 && idx > 0) onSwitch(tabs[idx - 1].id);
  }, { passive: true });
}

/* ── Pull-to-Refresh (Mobile PWA) ───────────────────────────────────────── */
export function attachPullToRefresh(onRefresh) {
  const indicator = document.createElement('div');
  indicator.className = 'rx-ptr-indicator no-print';
  indicator.setAttribute('aria-hidden', 'true');
  indicator.innerHTML = `<i class="ph ph-arrows-clockwise"></i><span>Release to refresh</span>`;
  document.body.appendChild(indicator);

  let startY = 0;
  let pulling = false;
  let ready = false;

  window.addEventListener('touchstart', (e) => {
    if (window.scrollY > 4 || e.touches.length !== 1) return;
    if (document.querySelector('.rx-modal-backdrop, .rx-sidebar.is-open')) return;
    startY = e.touches[0].clientY;
    pulling = true;
    ready = false;
  }, { passive: true });

  window.addEventListener('touchmove', (e) => {
    if (!pulling) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 76) {
      indicator.classList.add('is-visible');
      ready = true;
    } else {
      indicator.classList.remove('is-visible');
      ready = false;
    }
  }, { passive: true });

  window.addEventListener('touchend', async () => {
    if (!pulling) return;
    pulling = false;
    if (ready) {
      indicator.querySelector('span').textContent = 'Refreshing…';
      try { await onRefresh(); } catch (_) {}
      indicator.querySelector('span').textContent = 'Release to refresh';
      indicator.classList.remove('is-visible');
    }
  }, { passive: true });
}

/* ── Command Palette (Ctrl/Cmd + K) ─────────────────────────────────────── */
export function openCommandPalette(items = []) {
  const existing = document.getElementById('rxCommandPalette');
  if (existing) { existing.remove(); return; }

  const modal = openModal({
    id: 'rxCommandPalette',
    title: 'Quick Search',
    subtitle: 'Jump to tabs, actions, or team members',
    bodyHtml: `
      <div class="flex flex-col gap-3">
        <input id="rxPaletteInput" class="rx-input" type="search" placeholder="Search tabs, actions, members…" autocomplete="off" />
        <div id="rxPaletteList" class="flex flex-col gap-1" style="max-height:300px;overflow-y:auto;"></div>
      </div>
    `
  });

  const input = modal.el.querySelector('#rxPaletteInput');
  const list = modal.el.querySelector('#rxPaletteList');
  let selectedIdx = 0;

  const render = () => {
    const q = String(input.value || '').trim().toLowerCase();
    const filtered = q
      ? items.filter((it) => `${it.label} ${it.hint || ''} ${it.group || ''}`.toLowerCase().includes(q))
      : items;
    if (filtered.length === 0) {
      list.innerHTML = `<div class="text-sm text-muted text-center" style="padding:20px;">No matching items</div>`;
      return;
    }
    selectedIdx = Math.min(selectedIdx, filtered.length - 1);
    list.innerHTML = filtered.slice(0, 24).map((it, i) => `
      <button type="button" class="rx-palette-item ${i === selectedIdx ? 'is-selected' : ''}" data-idx="${i}">
        <i class="ph ${escapeHtml(it.icon || 'ph-arrow-right')}" aria-hidden="true"></i>
        <span class="flex-1 truncate font-medium">${escapeHtml(it.label)}</span>
        ${it.group ? `<span class="rx-pill is-neutral">${escapeHtml(it.group)}</span>` : ''}
      </button>
    `).join('');
    list.querySelectorAll('[data-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = filtered[Number(btn.dataset.idx)];
        modal.close();
        chosen?.action?.();
      });
    });
  };

  input.addEventListener('input', () => { selectedIdx = 0; render(); });
  input.addEventListener('keydown', (e) => {
    const btns = list.querySelectorAll('[data-idx]');
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIdx = Math.min(btns.length - 1, selectedIdx + 1);
      render();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIdx = Math.max(0, selectedIdx - 1);
      render();
    } else if (e.key === 'Enter' && btns[selectedIdx]) {
      e.preventDefault();
      btns[selectedIdx].click();
    }
  });
  render();
}

export function ensureManifestLink() {
  if (!document.querySelector('link[rel="manifest"]')) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = MANIFEST_PATH;
    document.head.appendChild(link);
  }
}
