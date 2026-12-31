// Copied from web/js/skeleton.js for /v2/ isolated preview.
/**
 * RosterX — Shared Skeleton Shimmer Template Helpers & Accessibility Hooks
 *
 * Pure vanilla ES module (zero dependencies). Works seamlessly with
 * web/css/skeleton.css tokens in both Light and Dark themes.
 */

/**
 * Update a polite empty-at-load role="status" live region.
 * Appends a non-breaking space when repeating the exact same text so VoiceOver re-announces.
 */
export function announceLoading(elOrId, message) {
  const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
  if (!el) return;
  const next = String(message || '');
  if (!next) {
    el.textContent = '';
    return;
  }
  el.textContent = el.textContent === next ? `${next}\u00A0` : next;
}

/**
 * Toggle aria-busy (and optional inert) on an async container.
 */
export function setBusy(el, busy, { useInert = false } = {}) {
  if (!el) return;
  if (busy) {
    el.setAttribute('aria-busy', 'true');
    if (useInert) el.setAttribute('inert', '');
  } else {
    el.removeAttribute('aria-busy');
    if (useInert) el.removeAttribute('inert');
  }
}

/**
 * Apply subtle fade + lift reveal class to populated content without breaking reduced motion.
 */
export function triggerReveal(el, { staggerChildren = false } = {}) {
  if (!el) return;
  if (staggerChildren) {
    Array.from(el.children).forEach((child, idx) => {
      if (child && child.style) {
        child.style.setProperty('--i', String(Math.min(idx, 8)));
        child.classList.remove('rx-reveal');
        void child.offsetWidth;
        child.classList.add('rx-reveal');
      }
    });
    return;
  }
  el.classList.remove('rx-reveal');
  void el.offsetWidth;
  el.classList.add('rx-reveal');
}

export function renderRadarSkeleton(count = 2, toneClass = 'rx-shimmer-slate') {
  const widths = ['68%', '56%', '74%', '62%'];
  return Array.from({ length: count }, (_, i) => `
    <div class="rx-shimmer-pill-row" aria-hidden="true">
      <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0;">
        <span class="rx-shimmer-circle rx-shimmer-fast ${toneClass}" style="width:8px;height:8px;"></span>
        <span class="rx-shimmer-bar rx-shimmer-fast ${toneClass}" style="width:${widths[i % widths.length]};height:12px;"></span>
      </div>
      <span class="rx-shimmer-bar rx-shimmer-fast ${toneClass}" style="width:32px;height:18px;border-radius:6px;flex-shrink:0;"></span>
    </div>
  `).join('');
}

export function renderRuleAuditSkeleton() {
  return `
    <div class="rx-shimmer-card" aria-hidden="true" style="padding:14px 16px;">
      <div style="display:flex;align-items:center;gap:12px;width:100%;">
        <span class="rx-shimmer-circle rx-shimmer-fast" style="width:28px;height:28px;"></span>
        <div style="flex:1;display:flex;flex-direction:column;gap:7px;">
          <span class="rx-shimmer-bar rx-shimmer-fast" style="width:52%;height:12px;"></span>
          <span class="rx-shimmer-bar rx-shimmer-bar-sm rx-shimmer-fast" style="width:34%;"></span>
        </div>
      </div>
    </div>
  `;
}

export function renderAuditStreamSkeleton(count = 4) {
  const widths = ['58%', '46%', '64%', '52%'];
  return Array.from({ length: count }, (_, i) => `
    <div class="rx-shimmer-card" aria-hidden="true" style="padding:11px 14px;">
      <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;">
        <span class="rx-shimmer-circle rx-shimmer-fast" style="width:28px;height:28px;"></span>
        <div style="flex:1;display:flex;flex-direction:column;gap:6px;min-width:0;">
          <span class="rx-shimmer-bar rx-shimmer-fast" style="width:${widths[i % widths.length]};height:11px;"></span>
          <span class="rx-shimmer-bar rx-shimmer-bar-sm rx-shimmer-fast" style="width:32%;"></span>
        </div>
      </div>
      <span class="rx-shimmer-bar rx-shimmer-fast" style="width:56px;height:18px;border-radius:9999px;flex-shrink:0;"></span>
    </div>
  `).join('');
}

export function renderTeamDirectorySkeleton(count = 5) {
  const widths = ['34%', '28%', '40%', '30%', '36%'];
  return Array.from({ length: count }, (_, i) => `
    <div class="rx-shimmer-card" aria-hidden="true">
      <div style="display:flex;align-items:center;gap:12px;flex:1;min-width:0;">
        <span class="rx-shimmer-circle" style="width:36px;height:36px;"></span>
        <div style="flex:1;display:flex;flex-direction:column;gap:7px;min-width:0;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="rx-shimmer-bar" style="width:${widths[i % widths.length]};height:13px;"></span>
            <span class="rx-shimmer-bar rx-shimmer-fast" style="width:56px;height:16px;border-radius:9999px;"></span>
            <span class="rx-shimmer-bar rx-shimmer-fast" style="width:48px;height:16px;border-radius:9999px;"></span>
          </div>
          <span class="rx-shimmer-bar rx-shimmer-bar-sm" style="width:46%;"></span>
        </div>
      </div>
      <span class="rx-shimmer-bar" style="width:88px;height:28px;border-radius:8px;flex-shrink:0;"></span>
    </div>
  `).join('');
}

export function renderRosterMatrixSkeleton(rows = 7, totalDays = 31) {
  const days = Math.max(28, Math.min(31, Number(totalDays) || 31));
  const nameWidths = ['76%', '62%', '84%', '68%', '72%', '60%', '80%'];
  return Array.from({ length: rows }, (_, r) => `
    <tr class="rx-skeleton-tr" aria-hidden="true">
      <td class="name-col sticky left-0 z-20 border-r border-b border-slate-300 px-3 py-2 text-left nm-table-sticky-col">
        <span class="rx-shimmer-bar" style="width:${nameWidths[r % nameWidths.length]};height:13px;"></span>
      </td>
      <td colspan="${days}" class="p-0">
        <div class="flex items-center">
          ${Array.from({ length: days }, () => `
            <div class="cell-box flex items-center justify-center border-r border-slate-200/70 dark:border-slate-800/70" style="padding:5px 2px;">
              <span class="rx-skeleton-cell rx-skeleton"></span>
            </div>
          `).join('')}
        </div>
      </td>
      <td class="border-l border-slate-300 px-1"><span class="rx-shimmer-bar rx-shimmer-fast" style="width:24px;height:14px;margin:0 auto;"></span></td>
      <td class="border-l border-slate-300 px-1"><span class="rx-shimmer-bar rx-shimmer-fast" style="width:24px;height:14px;margin:0 auto;"></span></td>
      <td class="border-l border-slate-300 px-1"><span class="rx-shimmer-bar rx-shimmer-fast" style="width:24px;height:14px;margin:0 auto;"></span></td>
      <td class="border-l border-slate-300 px-2"><span class="rx-shimmer-bar rx-shimmer-fast" style="width:52px;height:18px;border-radius:9999px;margin:0 auto;"></span></td>
    </tr>
  `).join('');
}

export function renderRecoveryListSkeleton(count = 4) {
  return `<div class="rx-shimmer-stack" aria-hidden="true">
    ${Array.from({ length: count }, (_, i) => `
      <div class="rx-shimmer-card">
        <div style="display:flex;align-items:center;gap:12px;flex:1;min-width:0;">
          <span class="rx-shimmer-circle" style="width:36px;height:36px;border-radius:10px;"></span>
          <div style="flex:1;display:flex;flex-direction:column;gap:7px;min-width:0;">
            <span class="rx-shimmer-bar" style="width:${i === 0 ? '48%' : '42%'};height:13px;"></span>
            <span class="rx-shimmer-bar rx-shimmer-bar-sm" style="width:68%;"></span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <span class="rx-shimmer-bar" style="width:68px;height:28px;border-radius:8px;"></span>
          <span class="rx-shimmer-bar" style="width:58px;height:28px;border-radius:8px;"></span>
          <span class="rx-shimmer-bar" style="width:68px;height:28px;border-radius:8px;"></span>
        </div>
      </div>
    `).join('')}
  </div>`;
}

export function renderRecoveryPreviewSkeleton(rows = 6, cols = 14) {
  return `<div class="rx-shimmer-stack" aria-hidden="true" style="padding:12px;">
    <div style="display:flex;gap:8px;align-items:center;padding-bottom:8px;border-bottom:1px solid var(--nm-divider);">
      <span class="rx-shimmer-bar" style="width:120px;height:18px;"></span>
      ${Array.from({ length: cols }, () => `<span class="rx-shimmer-bar rx-shimmer-fast" style="width:28px;height:18px;border-radius:5px;"></span>`).join('')}
    </div>
    ${Array.from({ length: rows }, () => `
      <div style="display:flex;gap:8px;align-items:center;">
        <span class="rx-shimmer-bar" style="width:120px;height:20px;"></span>
        ${Array.from({ length: cols }, () => `<span class="rx-shimmer-bar rx-shimmer-fast" style="width:28px;height:20px;border-radius:5px;"></span>`).join('')}
      </div>
    `).join('')}
  </div>`;
}

export function renderLeaveQueueSkeleton(count = 3) {
  return `<div class="rx-shimmer-stack" aria-hidden="true">
    ${Array.from({ length: count }, () => `
      <div class="rx-card" style="display:flex;flex-direction:column;gap:12px;padding:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div style="display:flex;flex-direction:column;gap:6px;flex:1;">
            <span class="rx-shimmer-bar" style="width:42%;height:15px;"></span>
            <span class="rx-shimmer-bar rx-shimmer-bar-sm" style="width:28%;"></span>
          </div>
          <span class="rx-shimmer-bar rx-shimmer-fast" style="width:66px;height:22px;border-radius:9999px;"></span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <span class="rx-shimmer-bar rx-shimmer-fast" style="width:88px;height:24px;border-radius:8px;"></span>
          <span class="rx-shimmer-bar rx-shimmer-fast" style="width:88px;height:24px;border-radius:8px;"></span>
        </div>
        <div style="display:flex;gap:8px;padding-top:6px;border-top:1px solid var(--nm-divider);">
          <span class="rx-shimmer-bar" style="width:118px;height:34px;border-radius:12px;"></span>
          <span class="rx-shimmer-bar" style="width:82px;height:34px;border-radius:12px;"></span>
        </div>
      </div>
    `).join('')}
  </div>`;
}

export function renderCredentialCardsSkeleton(count = 3) {
  return `<div class="rx-shimmer-stack" aria-hidden="true">
    ${Array.from({ length: count }, () => `
      <div class="rx-card" style="display:flex;flex-direction:column;gap:12px;padding:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding-bottom:8px;border-bottom:1px solid var(--nm-divider);">
          <div style="display:flex;align-items:center;gap:10px;flex:1;">
            <span class="rx-shimmer-circle" style="width:34px;height:34px;border-radius:10px;"></span>
            <span class="rx-shimmer-bar" style="width:38%;height:15px;"></span>
          </div>
          <span class="rx-shimmer-bar rx-shimmer-fast" style="width:64px;height:20px;border-radius:9999px;"></span>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <span class="rx-shimmer-bar rx-shimmer-bar-sm" style="width:52%;"></span>
          <span class="rx-shimmer-bar rx-shimmer-fast" style="width:74px;height:24px;border-radius:8px;"></span>
        </div>
      </div>
    `).join('')}
  </div>`;
}

export function renderBroadcastHistorySkeleton(count = 3) {
  return Array.from({ length: count }, () => `
    <div class="rx-shimmer-card" aria-hidden="true" style="flex-direction:column;align-items:stretch;gap:10px;padding:16px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <div style="display:flex;align-items:center;gap:8px;flex:1;">
          <span class="rx-shimmer-bar rx-shimmer-fast" style="width:64px;height:18px;border-radius:9999px;"></span>
          <span class="rx-shimmer-bar" style="width:46%;height:14px;"></span>
        </div>
        <span class="rx-shimmer-bar rx-shimmer-fast" style="width:92px;height:12px;"></span>
      </div>
      <span class="rx-shimmer-bar rx-shimmer-bar-sm" style="width:84%;"></span>
      <span class="rx-shimmer-bar rx-shimmer-bar-sm" style="width:62%;"></span>
    </div>
  `).join('');
}

export function renderAuditLogsSkeleton(count = 4) {
  return `<div class="rx-shimmer-stack" aria-hidden="true" style="padding:12px 4px;">
    ${Array.from({ length: count }, () => `
      <div class="rx-shimmer-card" style="padding:12px;">
        <div style="display:flex;flex-direction:column;gap:6px;flex:1;">
          <span class="rx-shimmer-bar" style="width:56%;height:12px;"></span>
          <span class="rx-shimmer-bar rx-shimmer-bar-sm" style="width:38%;"></span>
        </div>
        <span class="rx-shimmer-bar rx-shimmer-fast" style="width:58px;height:18px;border-radius:6px;"></span>
      </div>
    `).join('')}
  </div>`;
}
