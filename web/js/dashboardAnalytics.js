/**
 * RosterX — Admin Dashboard Analytics & Inline SVG Visualizations
 *
 * Zero-dependency ES module deriving 100% real telemetry from active RosterX
 * roster arrays, engineer records, and daily coverage verification rules:
 * - OK (Emerald #10b981): >=1 NS (cap 1), >=1 FS, >=1 SS, >=2 of FG/G/SG
 * - Minor (Amber #f59e0b): NS/FS/SS met with only 1 FG/G/SG, OR NS > 1
 * - Issue (Red #ef4444): Missing NS, FS, or SS, OR 0 of FG/G/SG
 */

import { daysInMonth, getIstNow, monthLabel, parsePeriodKey } from './dateUtils.js';

const MORNING_CODES = new Set(['FS', 'FG', 'G', 'SG']);
const OTHER_DAY_CODES = new Set(['FG', 'G', 'SG']);
const AFTERNOON_CODES = new Set(['SS']);
const NIGHT_CODES = new Set(['NS']);
const LEAVE_CODES = new Set(['L', 'LEAVE', 'SL', 'CL', 'EL', 'PL']);

export const STATUS_COLORS = {
  ok: '#10b981',     // Emerald
  minor: '#f59e0b',  // Amber
  issue: '#ef4444',  // Red
  off: '#f97316'     // Orange (Off / Leave / SW*)
};

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function classifyShift(raw) {
  const code = String(raw || '').trim().toUpperCase();
  if (!code) return 'empty';
  if (MORNING_CODES.has(code)) return 'morning';
  if (AFTERNOON_CODES.has(code)) return 'afternoon';
  if (NIGHT_CODES.has(code)) return 'night';
  if (LEAVE_CODES.has(code)) return 'leave';
  if (code === 'OFF' || code.startsWith('SW')) return 'off';
  return 'morning';
}

/**
 * Evaluate a single day's Day + Night NOC coverage status.
 * Rule: >=1 NS (cap 1), >=1 FS, >=1 SS, and >=2 other Day (FG / G / SG).
 */
export function evaluateDayCoverage({ fs = 0, fg = 0, g = 0, sg = 0, ss = 0, night = 0 } = {}) {
  const otherDay = fg + g + sg;
  const missingCritical = [];
  if (night < 1) missingCritical.push('NS');
  if (fs < 1) missingCritical.push('FS');
  if (ss < 1) missingCritical.push('SS');
  if (otherDay < 1) missingCritical.push('FG/G/SG');

  if (missingCritical.length > 0) {
    return {
      status: 'issue',
      color: STATUS_COLORS.issue,
      label: 'Issue',
      reason: `Missing ${missingCritical.join(', ')}`
    };
  }

  const minorNotes = [];
  if (otherDay === 1) minorNotes.push('Only 1 FG/G/SG');
  if (night > 1) minorNotes.push(`${night} NS (cap 1)`);

  if (minorNotes.length > 0) {
    return {
      status: 'minor',
      color: STATUS_COLORS.minor,
      label: 'Minor',
      reason: minorNotes.join(' · ')
    };
  }

  return {
    status: 'ok',
    color: STATUS_COLORS.ok,
    label: 'OK',
    reason: 'All coverage targets met'
  };
}

/**
 * Count shift codes for a single day index across the roster.
 */
function countDayShifts(roster, idx) {
  let fs = 0, fg = 0, g = 0, sg = 0, ss = 0, night = 0, offLeave = 0;
  (roster || []).forEach(eng => {
    const code = String(eng.shifts && eng.shifts[idx] !== undefined ? eng.shifts[idx] : '').trim().toUpperCase();
    if (!code) return;
    if (code === 'FS') fs += 1;
    else if (code === 'FG') fg += 1;
    else if (code === 'G') g += 1;
    else if (code === 'SG') sg += 1;
    else if (code === 'SS') ss += 1;
    else if (code === 'NS') night += 1;
    else if (LEAVE_CODES.has(code) || code === 'OFF' || code.startsWith('SW')) offLeave += 1;
    else if (OTHER_DAY_CODES.has(code)) g += 1;
    else fg += 1;
  });
  const otherDay = fg + g + sg;
  const dayDesk = fs + otherDay + ss;
  return {
    fs, fg, g, sg, ss, night, offLeave, otherDay, dayDesk,
    total: dayDesk + night + offLeave,
    verification: evaluateDayCoverage({ fs, fg, g, sg, ss, night })
  };
}

/**
 * Derive the 5 real KPI metrics synced with the daily coverage verification rule.
 */
export function computeDashboardKpis({
  gridRoster = [],
  todayRoster = [],
  engineersList = [],
  auditState = null,
  totalDays = 30,
  todayDay = null
} = {}) {
  const ist = getIstNow();
  const dIdx = Math.max(0, (todayDay || ist.getDate()) - 1);

  const rosterForMonth = Array.isArray(gridRoster) && gridRoster.length > 0 ? gridRoster : todayRoster;
  const rosterForToday = Array.isArray(todayRoster) && todayRoster.length > 0 ? todayRoster : gridRoster;

  const totalEngineers = Array.isArray(engineersList) && engineersList.length > 0
    ? engineersList.length
    : rosterForMonth.length;

  const activeEngineers = Array.isArray(engineersList) && engineersList.length > 0
    ? engineersList.filter(e => String(e.status || 'Active').toLowerCase() === 'active').length
    : rosterForMonth.length;

  const resignedCount = Math.max(0, totalEngineers - activeEngineers);

  const todayCounts = countDayShifts(rosterForToday, dIdx);
  const dayToday = todayCounts.dayDesk;
  const nightToday = todayCounts.night;
  const offToday = todayCounts.offLeave;
  const assignedToday = todayCounts.total;
  const onDutyToday = dayToday + nightToday;

  const effectiveDays = Math.max(1, totalDays || 30);
  const hasMonthShifts = rosterForMonth.some(
    e => Array.isArray(e.shifts) && e.shifts.some(s => String(s || '').trim() !== '')
  );

  let okDays = 0;
  let minorDays = 0;
  let issueDays = 0;
  let nightMonthTotal = 0;

  if (hasMonthShifts) {
    for (let day = 1; day <= effectiveDays; day++) {
      const c = countDayShifts(rosterForMonth, day - 1);
      nightMonthTotal += c.night;
      if (c.verification.status === 'ok') okDays += 1;
      else if (c.verification.status === 'minor') minorDays += 1;
      else issueDays += 1;
    }
  }

  const nightViolations = auditState?.nightViolations?.length || 0;
  const deskViolations = auditState?.deskViolations?.length || 0;
  const fatigueViolations = auditState?.fatigueViolations?.length || 0;

  // Compliance % synced to daily coverage verification (OK days / total days)
  const compliancePct = hasMonthShifts
    ? Math.max(0, Math.min(100, Math.round((okDays / effectiveDays) * 1000) / 10))
    : null;

  const coverageIssuesTotal = issueDays + minorDays;
  const nightAvgPerEng = rosterForMonth.length > 0
    ? Math.round((nightMonthTotal / rosterForMonth.length) * 10) / 10
    : 0;

  return {
    hasData: hasMonthShifts || assignedToday > 0,
    totalEngineers,
    activeEngineers,
    resignedCount,
    onDutyToday,
    dayToday,
    nightToday,
    offToday,
    assignedToday,
    compliancePct,
    compliantDays: okDays,
    minorDays,
    issueDays,
    violationCount: coverageIssuesTotal,
    nightViolations,
    deskViolations,
    fatigueViolations,
    nightMonthTotal,
    nightAvgPerEng,
    totalDays: effectiveDays
  };
}

/**
 * Derive daily coverage trend points for 7d, 14d, or full Month,
 * each tagged with exact coverage verification status (ok | minor | issue).
 */
export function computeCoverageSeries({
  roster = [],
  periodKey,
  totalDays = null,
  rangeMode = 'month'
} = {}) {
  const { year, month } = parsePeriodKey(periodKey);
  const monthDays = totalDays || daysInMonth(year, month);
  const shortMonth = monthLabel(periodKey, 'short').split(' ')[0] || '';
  const ist = getIstNow();
  const isCurrentMonth = ist.getFullYear() === year && (ist.getMonth() + 1) === month;
  const anchorDay = isCurrentMonth ? ist.getDate() : monthDays;

  let startDay = 1;
  let endDay = monthDays;
  if (rangeMode === '7d') {
    endDay = Math.min(monthDays, Math.max(7, anchorDay));
    startDay = Math.max(1, endDay - 6);
  } else if (rangeMode === '14d') {
    endDay = Math.min(monthDays, Math.max(14, anchorDay));
    startDay = Math.max(1, endDay - 13);
  }

  const points = [];
  for (let day = startDay; day <= endDay; day++) {
    const counts = countDayShifts(roster, day - 1);
    points.push({
      day,
      label: `${String(day).padStart(2, '0')} ${shortMonth}`.trim(),
      ...counts
    });
  }
  return points;
}

/**
 * Derive stacked per-engineer workload rows for the active month.
 */
export function computeEngineerWorkload(roster = [], totalDays = 30) {
  const days = Math.max(1, totalDays || 30);
  return (roster || []).map(eng => {
    let morning = 0;
    let afternoon = 0;
    let night = 0;
    let off = 0;
    let leave = 0;
    const shifts = Array.isArray(eng.shifts) ? eng.shifts : [];
    for (let i = 0; i < Math.min(shifts.length, days); i++) {
      const cat = classifyShift(shifts[i]);
      if (cat === 'morning') morning += 1;
      else if (cat === 'afternoon') afternoon += 1;
      else if (cat === 'night') night += 1;
      else if (cat === 'off') off += 1;
      else if (cat === 'leave') leave += 1;
    }
    const duty = morning + afternoon + night;
    return {
      id: eng.id || eng.engineer_id || '',
      name: eng.name || 'Team Member',
      morning,
      afternoon,
      night,
      off,
      leave,
      duty,
      total: duty + off + leave
    };
  }).sort((a, b) => b.duty - a.duty || a.name.localeCompare(b.name));
}

/**
 * One-time tabular-numeral CountUp roll (respects prefers-reduced-motion).
 */
export function animateCountUp(el, target, { suffix = '', decimals = 0, duration = 420 } = {}) {
  if (!el) return;
  if (target === null || target === undefined || Number.isNaN(Number(target))) {
    el.textContent = '—';
    return;
  }
  const num = Number(target);
  const formatted = `${num.toFixed(decimals)}${suffix}`;
  const key = `${num}|${decimals}|${suffix}`;
  if (el.dataset.rxCountKey === key) {
    el.textContent = formatted;
    return;
  }
  el.dataset.rxCountKey = key;

  const prefersReduced = typeof window !== 'undefined'
    && window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (prefersReduced || num === 0) {
    el.textContent = formatted;
    return;
  }

  const start = performance.now();
  const from = 0;
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const val = from + (num - from) * eased;
    el.textContent = `${val.toFixed(decimals)}${suffix}`;
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = formatted;
    }
  };
  requestAnimationFrame(step);
}

/**
 * Monotone cubic Hermite spline (Fritsch-Carlson) for silky, fluid curves
 * that flow organically without false overshoots above peaks or below 0.
 */
function buildSmoothPath(coords, yMin, yMax) {
  const n = coords.length;
  if (n === 0) return '';
  if (n === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  if (n === 2) {
    const mx = (coords[0].x + coords[1].x) / 2;
    return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)} C ${mx.toFixed(1)} ${coords[0].y.toFixed(1)}, ${mx.toFixed(1)} ${coords[1].y.toFixed(1)}, ${coords[1].x.toFixed(1)} ${coords[1].y.toFixed(1)}`;
  }

  const dx = [];
  const dy = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(0.001, coords[i + 1].x - coords[i].x);
    const dyi = coords[i + 1].y - coords[i].y;
    dx.push(dxi);
    dy.push(dyi);
    m.push(dyi / dxi);
  }

  const tangents = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = dx[i - 1] + 2 * dx[i];
      const w2 = 2 * dx[i - 1] + dx[i];
      tangents[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]);
    }
  }

  const clampY = (y) => Math.max(yMin, Math.min(yMax, y));
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const seg = dx[i] / 3;
    const cp1x = coords[i].x + seg;
    const cp1y = clampY(coords[i].y + tangents[i] * seg);
    const cp2x = coords[i + 1].x - seg;
    const cp2y = clampY(coords[i + 1].y - tangents[i + 1] * seg);
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${coords[i + 1].x.toFixed(1)} ${coords[i + 1].y.toFixed(1)}`;
  }
  return d;
}

/**
 * Render the Daily Coverage Trend SVG chart:
 * - Thin fluid curves with zero dots at rest (hover crosshair dots only)
 * - Adaptive dual-layer glow (subtle in Light mode, richer neon bloom in Dark mode)
 * - Day Coverage line graded horizontally (Emerald OK, Amber Minor, Red Issue)
 * - Off / Leave / SW* line in crisp Orange (#f97316)
 * - Liquid left-to-right draw animation on initial load & range/data changes only
 */
export function renderCoverageTrendChart(container, series, { periodTitle = 'Active Month' } = {}) {
  if (!container) return;

  const hasValues = Array.isArray(series) && series.length > 0 && series.some(p => p.total > 0);
  if (!hasValues) {
    delete container.dataset.rxSeriesSig;
    container.innerHTML = `
      <div class="p-8 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
        <i class="ph ph-chart-line text-2xl block mb-1.5 opacity-60" aria-hidden="true"></i>
        No shift assignments recorded for ${escapeHtml(periodTitle)} yet. Populate the Roster Matrix to see daily coverage trends.
      </div>
    `;
    return;
  }

  // Skip re-rendering identical series so background polling never replays draw animation
  const seriesSig = `${periodTitle}|${series.map(p => `${p.day}:${p.dayDesk}:${p.offLeave}:${p.night}:${p.verification.status}`).join(',')}`;
  if (container.dataset.rxSeriesSig === seriesSig && container.querySelector('.rx-trend-svg')) {
    return;
  }
  container.dataset.rxSeriesSig = seriesSig;

  const width = 920;
  const height = 256;
  const padL = 36;
  const padR = 32;
  const padT = 20;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const yBottom = padT + plotH;

  const rawMax = Math.max(4, ...series.map(p => Math.max(p.dayDesk, p.offLeave, p.night)));
  const yMax = Math.ceil(rawMax / 2) * 2;
  const yTicks = 4;

  const xOf = (idx) => series.length <= 1
    ? padL + plotW / 2
    : padL + (idx / (series.length - 1)) * plotW;
  const yOf = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;

  const dayCoords = series.map((p, i) => ({ x: xOf(i), y: yOf(p.dayDesk), p }));
  const offCoords = series.map((p, i) => ({ x: xOf(i), y: yOf(p.offLeave), p }));

  const dayLine = buildSmoothPath(dayCoords, padT, yBottom);
  const offLine = buildSmoothPath(offCoords, padT, yBottom);

  const dayArea = `${dayLine} L ${dayCoords[dayCoords.length - 1].x.toFixed(1)} ${yBottom.toFixed(1)} L ${dayCoords[0].x.toFixed(1)} ${yBottom.toFixed(1)} Z`;
  const offArea = `${offLine} L ${offCoords[offCoords.length - 1].x.toFixed(1)} ${yBottom.toFixed(1)} L ${offCoords[0].x.toFixed(1)} ${yBottom.toFixed(1)} Z`;

  // Horizontal gradient stops mapped to each day's exact verification status
  const strokeStops = series.map((p, i) => {
    const pct = series.length <= 1 ? 0 : ((i / (series.length - 1)) * 100);
    return `<stop offset="${pct.toFixed(2)}%" stop-color="${p.verification.color}" />`;
  }).join('');

  const areaStops = series.map((p, i) => {
    const pct = series.length <= 1 ? 0 : ((i / (series.length - 1)) * 100);
    return `<stop offset="${pct.toFixed(2)}%" stop-color="${p.verification.color}" stop-opacity="0.16" />`;
  }).join('');

  const gridLines = Array.from({ length: yTicks + 1 }, (_, i) => {
    const val = Math.round((yMax / yTicks) * i);
    const y = yOf(val);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" class="rx-trend-grid" />
      <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="rx-trend-axis-text">${val}</text>
    `;
  }).join('');

  const labelStep = series.length > 18 ? 3 : series.length > 10 ? 2 : 1;
  const xLabels = series.map((p, i) => {
    if (i !== 0 && i !== series.length - 1 && i % labelStep !== 0) return '';
    return `<text x="${xOf(i).toFixed(1)}" y="${height - 10}" text-anchor="middle" class="rx-trend-axis-text">${escapeHtml(p.label)}</text>`;
  }).join('');

  const okCount = series.filter(p => p.verification.status === 'ok').length;
  const minorCount = series.filter(p => p.verification.status === 'minor').length;
  const issueCount = series.filter(p => p.verification.status === 'issue').length;

  const tableRows = series.map(p => (
    `<tr><td>${escapeHtml(p.label)}</td><td>${p.dayDesk}</td><td>${p.offLeave}</td><td>${p.night}</td><td>${escapeHtml(p.verification.label)}: ${escapeHtml(p.verification.reason)}</td></tr>`
  )).join('');

  const ariaSummary = `Daily coverage verification for ${periodTitle}: ${okCount} OK, ${minorCount} minor, and ${issueCount} issue days. Off/Leave/SW* shown in orange.`;

  container.innerHTML = `
    <figure class="rx-trend-figure">
      <figcaption class="rx-sr-only">${escapeHtml(ariaSummary)}</figcaption>
      <div class="rx-trend-svg-wrap" data-rx-trend-wrap>
        <svg class="rx-trend-svg rx-trend-animate" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaSummary)}" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="rxDayStatusStroke" x1="${padL}" y1="0" x2="${width - padR}" y2="0" gradientUnits="userSpaceOnUse">
              ${strokeStops}
            </linearGradient>
            <linearGradient id="rxDayStatusArea" x1="${padL}" y1="0" x2="${width - padR}" y2="0" gradientUnits="userSpaceOnUse">
              ${areaStops}
            </linearGradient>
            <linearGradient id="rxDayVertMask" x1="0" y1="${padT}" x2="0" y2="${yBottom}" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#ffffff" stop-opacity="1" />
              <stop offset="100%" stop-color="#ffffff" stop-opacity="0.04" />
            </linearGradient>
            <mask id="rxDayFadeMask">
              <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="url(#rxDayVertMask)" />
            </mask>
            <linearGradient id="rxOffOrangeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#f97316" stop-opacity="0.18" />
              <stop offset="100%" stop-color="#f97316" stop-opacity="0.01" />
            </linearGradient>
            <filter id="rxTrendGlowSoft" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">
              <feGaussianBlur stdDeviation="3.6" />
            </filter>
          </defs>
          ${gridLines}
          <path class="rx-trend-area rx-trend-area--off" d="${offArea}" fill="url(#rxOffOrangeGrad)" />
          <path class="rx-trend-area rx-trend-area--day" d="${dayArea}" fill="url(#rxDayStatusArea)" mask="url(#rxDayFadeMask)" />
          <!-- Adaptive dual-layer glow halos (userSpaceOnUse prevents flat-segment clipping) -->
          <path class="rx-trend-glow rx-trend-glow--off rx-trend-draw rx-trend-draw--off" pathLength="1" d="${offLine}" fill="none" stroke="${STATUS_COLORS.off}" stroke-linecap="round" stroke-linejoin="round" filter="url(#rxTrendGlowSoft)" />
          <path class="rx-trend-glow rx-trend-glow--day rx-trend-draw rx-trend-draw--day" pathLength="1" d="${dayLine}" fill="none" stroke="url(#rxDayStatusStroke)" stroke-linecap="round" stroke-linejoin="round" filter="url(#rxTrendGlowSoft)" />
          <!-- Crisp thin fluid core lines (zero dots at rest) -->
          <path class="rx-trend-line rx-trend-line--off rx-trend-draw rx-trend-draw--off" pathLength="1" d="${offLine}" fill="none" stroke="${STATUS_COLORS.off}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          <path class="rx-trend-line rx-trend-line--day rx-trend-draw rx-trend-draw--day" pathLength="1" d="${dayLine}" fill="none" stroke="url(#rxDayStatusStroke)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
          <!-- Interactive hover crosshair & indicator dots (hidden at rest) -->
          <line data-rx-crosshair x1="0" y1="${padT}" x2="0" y2="${yBottom}" stroke="var(--nm-text-muted)" stroke-opacity="0.45" stroke-dasharray="3 3" visibility="hidden" />
          <circle data-rx-dot-day r="4.5" fill="${STATUS_COLORS.ok}" stroke="#ffffff" stroke-width="1.8" visibility="hidden" />
          <circle data-rx-dot-off r="4" fill="${STATUS_COLORS.off}" stroke="#ffffff" stroke-width="1.8" visibility="hidden" />
          ${xLabels}
        </svg>
        <div class="rx-trend-tooltip" data-rx-tooltip aria-hidden="true"></div>
      </div>
      <div class="rx-trend-legend" aria-hidden="true">
        <span class="rx-trend-legend-item"><span class="rx-legend-dot" style="background:${STATUS_COLORS.ok};"></span>Day OK (${okCount})</span>
        <span class="rx-trend-legend-item"><span class="rx-legend-dot" style="background:${STATUS_COLORS.minor};"></span>Minor (${minorCount})</span>
        <span class="rx-trend-legend-item"><span class="rx-legend-dot" style="background:${STATUS_COLORS.issue};"></span>Issue (${issueCount})</span>
        <span class="rx-trend-legend-item"><span class="rx-legend-dot" style="background:${STATUS_COLORS.off};"></span>Off / Leave / SW*</span>
      </div>
      <table class="rx-sr-only">
        <caption>Daily Coverage Breakdown — ${escapeHtml(periodTitle)}</caption>
        <thead><tr><th>Date</th><th>Day Desk</th><th>Off/Leave/SW*</th><th>Night Shift</th><th>Verification</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
    </figure>
  `;

  // Wire lightweight pointer crosshair & tooltip
  const wrap = container.querySelector('[data-rx-trend-wrap]');
  const svg = container.querySelector('svg');
  const tooltip = container.querySelector('[data-rx-tooltip]');
  const crosshair = container.querySelector('[data-rx-crosshair]');
  const dotDay = container.querySelector('[data-rx-dot-day]');
  const dotOff = container.querySelector('[data-rx-dot-off]');
  if (!wrap || !svg || !tooltip) return;

  const hideTip = () => {
    tooltip.classList.remove('is-visible');
    crosshair?.setAttribute('visibility', 'hidden');
    dotDay?.setAttribute('visibility', 'hidden');
    dotOff?.setAttribute('visibility', 'hidden');
  };

  const showAtIndex = (idx) => {
    const clamped = Math.max(0, Math.min(series.length - 1, idx));
    const dPt = dayCoords[clamped];
    const oPt = offCoords[clamped];
    if (!dPt || !oPt) return;

    const p = dPt.p;
    const v = p.verification;

    crosshair?.setAttribute('x1', dPt.x.toFixed(1));
    crosshair?.setAttribute('x2', dPt.x.toFixed(1));
    crosshair?.setAttribute('visibility', 'visible');

    dotDay?.setAttribute('cx', dPt.x.toFixed(1));
    dotDay?.setAttribute('cy', dPt.y.toFixed(1));
    dotDay?.setAttribute('fill', v.color);
    dotDay?.setAttribute('visibility', 'visible');

    dotOff?.setAttribute('cx', oPt.x.toFixed(1));
    dotOff?.setAttribute('cy', oPt.y.toFixed(1));
    dotOff?.setAttribute('visibility', 'visible');

    tooltip.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
        <strong>${escapeHtml(p.label)}</strong>
        <span style="padding:1px 6px;border-radius:9999px;font-size:10px;font-weight:800;color:#fff;background:${v.color};">${escapeHtml(v.label)}</span>
      </div>
      <div style="font-size:10px;color:var(--nm-text-muted);margin-bottom:5px;">${escapeHtml(v.reason)}</div>
      <div style="display:flex;justify-content:space-between;gap:10px;font-variant-numeric:tabular-nums;">
        <span style="color:${v.color};font-weight:700;">Day Desk</span><strong>${p.dayDesk}</strong>
      </div>
      <div style="font-size:10px;color:var(--nm-text-muted);font-variant-numeric:tabular-nums;margin-bottom:2px;">
        FS ${p.fs} · FG/G/SG ${p.otherDay} · SS ${p.ss}
      </div>
      <div style="display:flex;justify-content:space-between;gap:10px;font-variant-numeric:tabular-nums;">
        <span style="color:#6366f1;font-weight:700;">Night (NS)</span><strong>${p.night}</strong>
      </div>
      <div style="display:flex;justify-content:space-between;gap:10px;font-variant-numeric:tabular-nums;">
        <span style="color:${STATUS_COLORS.off};font-weight:700;">Off / L / SW*</span><strong>${p.offLeave}</strong>
      </div>
    `;

    const pctX = dPt.x / width;
    if (pctX > 0.65) {
      tooltip.style.left = 'auto';
      tooltip.style.right = `${Math.max(8, (1 - pctX) * 100 + 3)}%`;
    } else {
      tooltip.style.right = 'auto';
      tooltip.style.left = `${Math.max(2, pctX * 100 + 2)}%`;
    }
    tooltip.classList.add('is-visible');
  };

  svg.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const ratio = (relX - padL) / plotW;
    const idx = Math.round(ratio * (series.length - 1));
    showAtIndex(idx);
  });

  svg.addEventListener('pointerleave', hideTip);
  svg.addEventListener('pointercancel', hideTip);
}

/**
 * Render stacked horizontal bars showing monthly workload balance per engineer.
 */
export function renderWorkloadMatrix(container, rows, { searchQuery = '', onSelectEngineer = null } = {}) {
  if (!container) return;

  const q = String(searchQuery || '').trim().toLowerCase();
  const filtered = q
    ? (rows || []).filter(r => r.name.toLowerCase().includes(q))
    : (rows || []);

  if (!Array.isArray(rows) || rows.length === 0 || rows.every(r => r.total === 0)) {
    container.innerHTML = `
      <div class="p-6 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
        No monthly shift assignments loaded yet.
      </div>
    `;
    return;
  }

  if (filtered.length === 0) {
    container.innerHTML = `<div class="rx-search-empty-note">No engineers match “${escapeHtml(searchQuery)}”.</div>`;
    return;
  }

  const maxTotal = Math.max(1, ...rows.map(r => r.total));
  container.innerHTML = '';

  filtered.forEach(row => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rx-workload-row';
    btn.title = `${row.name}: ${row.morning} morning, ${row.afternoon} afternoon, ${row.night} night, ${row.off} off, ${row.leave} leave. Click to open Roster Matrix.`;

    const pct = (n) => ((n / maxTotal) * 100).toFixed(2);
    btn.innerHTML = `
      <span class="rx-workload-name">${escapeHtml(row.name)}</span>
      <span class="rx-workload-track" aria-hidden="true">
        ${row.morning > 0 ? `<span class="rx-bar-seg rx-bar-seg--morning" style="width:${pct(row.morning)}%"></span>` : ''}
        ${row.afternoon > 0 ? `<span class="rx-bar-seg rx-bar-seg--afternoon" style="width:${pct(row.afternoon)}%"></span>` : ''}
        ${row.night > 0 ? `<span class="rx-bar-seg rx-bar-seg--night" style="width:${pct(row.night)}%"></span>` : ''}
        ${row.off > 0 ? `<span class="rx-bar-seg rx-bar-seg--off" style="width:${pct(row.off)}%"></span>` : ''}
        ${row.leave > 0 ? `<span class="rx-bar-seg rx-bar-seg--leave" style="width:${pct(row.leave)}%"></span>` : ''}
      </span>
      <span class="rx-workload-meta">${row.duty}d duty</span>
    `;
    btn.addEventListener('click', () => {
      if (typeof onSelectEngineer === 'function') onSelectEngineer(row);
    });
    container.appendChild(btn);
  });
}
