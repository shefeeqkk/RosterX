/**
 * RosterX Web UI v2 — Roster & Metrics Normalizers (Zero Hardcoded Names/Data)
 */

import { getIstNow, daysInMonth, parsePeriodKey, currentPeriodKey } from './dateUtils.js';
import { isWorkingShift, shiftCategory, SHIFT_TIMINGS } from './ui.js';

/**
 * Normalize a roster payload from GET /api/roster into a unified shape:
 * { periodKey, year, month, totalDays, rows: [{ id, name, username, status, role, shifts: { [dayNum]: code } }], available: boolean }
 */
export function normalizeRosterPayload(raw, fallbackPeriodKey = null) {
  const doc = raw?.document || (raw?.data && !Array.isArray(raw.data) ? raw.data : raw) || {};
  const periodKey = doc?.month_id || doc?._id || raw?.period_key || raw?.month_id || fallbackPeriodKey || currentPeriodKey();
  const parsed = parsePeriodKey(periodKey) || { year: getIstNow().getFullYear(), month: getIstNow().getMonth() + 1 };
  const totalDays = daysInMonth(parsed.year, parsed.month);

  const candidates = [doc?.engineers, doc?.roster, doc?.rows, raw?.engineers, raw?.roster, raw?.rows];
  const rawList = candidates.find((arr) => Array.isArray(arr) && arr.length > 0) || [];

  const rows = rawList.map((entry, idx) => {
    const shiftMap = {};
    const src = entry?.shifts || entry?.schedule || entry?.days || {};
    if (Array.isArray(src)) {
      src.forEach((code, i) => {
        const clean = String(code || '').trim().toUpperCase();
        if (clean) shiftMap[i + 1] = clean;
      });
    } else if (src && typeof src === 'object') {
      Object.entries(src).forEach(([k, v]) => {
        const dayNum = Number(String(k).replace(/\D/g, ''));
        const clean = String(v || '').trim().toUpperCase();
        if (dayNum >= 1 && dayNum <= 31 && clean) shiftMap[dayNum] = clean;
      });
    }
    const name = String(entry?.name || entry?.display_name || entry?.full_name || entry?.username || `Member ${idx + 1}`).trim();
    return {
      id: entry?.id || entry?._id || entry?.username || `row_${idx}`,
      username: String(entry?.username || entry?.id || '').trim().toLowerCase(),
      name,
      full_name: String(entry?.full_name || name).trim(),
      status: String(entry?.status || 'Active').trim(),
      role: String(entry?.role || 'engineer').trim().toLowerCase(),
      shifts: shiftMap,
      raw: entry
    };
  });

  const hasAnyShift = rows.some((r) => Object.keys(r.shifts).length > 0);
  return {
    periodKey,
    year: parsed.year,
    month: parsed.month,
    totalDays,
    rows,
    available: rows.length > 0 && hasAnyShift
  };
}

/**
 * Compute real rule compliance audit metrics from the normalized roster.
 * Never fabricates scores — returns null when roster has no data.
 */
export function computeComplianceAudit(rosterNorm) {
  if (!rosterNorm || !rosterNorm.available) return null;
  const violations = [];
  let totalChecks = 0;
  let passedChecks = 0;

  for (let d = 1; d <= rosterNorm.totalDays; d++) {
    let nsCount = 0;
    let fsCount = 0;
    let ssCount = 0;
    rosterNorm.rows.forEach((row) => {
      const code = row.shifts[d] || '';
      if (code === 'NS') nsCount++;
      if (code === 'FS') fsCount++;
      if (code === 'SS') ssCount++;
    });

    // Check 1: Night Shift <= 1
    totalChecks++;
    if (nsCount <= 1) passedChecks++;
    else violations.push({ day: d, severity: 'high', title: `Multiple Night Shifts on Day ${d}`, detail: `${nsCount} members assigned NS (cap: 1).` });

    // Check 2: First Shift coverage >= 1
    totalChecks++;
    if (fsCount >= 1) passedChecks++;
    else violations.push({ day: d, severity: 'medium', title: `No FS assigned on Day ${d}`, detail: 'Morning handoff slot is uncovered.' });

    // Check 3: Second Shift coverage >= 1
    totalChecks++;
    if (ssCount >= 1) passedChecks++;
    else violations.push({ day: d, severity: 'medium', title: `No SS assigned on Day ${d}`, detail: 'Evening monitoring slot is uncovered.' });
  }

  // Post-night rest & consecutive working days cap
  rosterNorm.rows.forEach((row) => {
    let streak = 0;
    for (let d = 1; d <= rosterNorm.totalDays; d++) {
      const code = row.shifts[d] || '';
      const prev = d > 1 ? (row.shifts[d - 1] || '') : '';

      if (prev === 'NS' && (code === 'FS' || code === 'FG' || code === 'G')) {
        totalChecks++;
        violations.push({ day: d, severity: 'high', title: `Rest violation: ${row.name}`, detail: `Day ${d}: ${prev} followed immediately by ${code}.` });
      } else if (prev === 'NS') {
        totalChecks++;
        passedChecks++;
      }

      if (isWorkingShift(code)) {
        streak++;
        if (streak === 7) {
          totalChecks++;
          violations.push({ day: d, severity: 'medium', title: `6-day streak exceeded: ${row.name}`, detail: `Day ${d} is consecutive working day #${streak}.` });
        }
      } else {
        if (streak > 0 && streak <= 6) {
          totalChecks++;
          passedChecks++;
        }
        streak = 0;
      }
    }
  });

  const pct = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 1000) / 10 : null;
  return {
    compliancePct: pct,
    totalChecks,
    passedChecks,
    violationCount: violations.length,
    violations
  };
}

/**
 * Compute daily coverage + swaps/leaves trend strictly from real loaded records.
 * Returns { points: [], insufficient: boolean } — NEVER pads zeros or fakes points.
 */
export function buildTrendSeries(rosterNorm, leaveQueue = [], swapsList = [], range = 'month') {
  if (!rosterNorm || !rosterNorm.available) {
    return { labels: [], onDuty: [], swapsLeaves: [], insufficient: true, openedCount: 0, totalSwapsLeaves: 0 };
  }

  const leaveByDay = new Map();
  (Array.isArray(leaveQueue) ? leaveQueue : []).forEach((req) => {
    const dates = Array.isArray(req?.dates) ? req.dates : [];
    dates.forEach((ds) => {
      const m = String(ds || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m && `${m[1]}-${m[2]}` === rosterNorm.periodKey) {
        const day = Number(m[3]);
        leaveByDay.set(day, (leaveByDay.get(day) || 0) + 1);
      }
    });
  });

  const daily = [];
  for (let d = 1; d <= rosterNorm.totalDays; d++) {
    let onDuty = 0;
    let swapOrLeave = leaveByDay.get(d) || 0;
    let hasCell = false;
    rosterNorm.rows.forEach((row) => {
      const c = row.shifts[d] || '';
      if (c) hasCell = true;
      if (isWorkingShift(c)) onDuty++;
      else if (c === 'L' || c.startsWith('SW')) swapOrLeave++;
    });
    if (hasCell) {
      daily.push({ day: d, label: `${String(d).padStart(2, '0')}`, onDuty, swapOrLeave });
    }
  }

  // Group according to timeframe switcher
  let grouped = [];
  if (range === 'day') {
    const istDay = getIstNow().getDate();
    grouped = daily.filter((p) => p.day >= Math.max(1, istDay - 6) && p.day <= Math.min(rosterNorm.totalDays, istDay));
    if (grouped.length < 2) grouped = daily.slice(-7);
  } else if (range === 'week') {
    for (let w = 0; w < 5; w++) {
      const slice = daily.filter((p) => p.day >= w * 7 + 1 && p.day <= (w + 1) * 7);
      if (slice.length > 0) {
        grouped.push({
          label: `Week ${w + 1}`,
          onDuty: Math.round((slice.reduce((a, b) => a + b.onDuty, 0) / slice.length) * 10) / 10,
          swapOrLeave: slice.reduce((a, b) => a + b.swapOrLeave, 0)
        });
      }
    }
  } else if (range === 'year') {
    // Only plot months we actually loaded — never fabricate other months!
    grouped = [{
      label: rosterNorm.periodKey,
      onDuty: daily.length ? Math.round((daily.reduce((a, b) => a + b.onDuty, 0) / daily.length) * 10) / 10 : 0,
      swapOrLeave: daily.reduce((a, b) => a + b.swapOrLeave, 0)
    }];
  } else {
    grouped = daily;
  }

  if (grouped.length < 2) {
    return {
      labels: [],
      onDuty: [],
      swapsLeaves: [],
      insufficient: true,
      totalDaysWithData: daily.length,
      totalSwapsLeaves: daily.reduce((a, b) => a + b.swapOrLeave, 0)
    };
  }

  return {
    labels: grouped.map((g) => g.label),
    onDuty: grouped.map((g) => g.onDuty),
    swapsLeaves: grouped.map((g) => g.swapOrLeave),
    insufficient: false,
    totalDaysWithData: daily.length,
    totalSwapsLeaves: daily.reduce((a, b) => a + b.swapOrLeave, 0) + (Array.isArray(swapsList) ? swapsList.length : 0)
  };
}

/**
 * Compute shift distribution counts by category across the loaded roster period.
 */
export function buildShiftDistribution(rosterNorm) {
  if (!rosterNorm || !rosterNorm.available) return null;
  const counts = { FS: 0, FG: 0, G: 0, SG: 0, SS: 0, NS: 0, OFF: 0, L: 0, SW: 0 };
  rosterNorm.rows.forEach((row) => {
    Object.values(row.shifts).forEach((code) => {
      const cat = shiftCategory(code);
      if (cat in counts) counts[cat]++;
    });
  });
  return counts;
}

/**
 * Compute an Engineer's live current or next shift strictly from real roster data & IST clock.
 */
export function computeCurrentOrNextShift(rosterNorm, username) {
  if (!rosterNorm || !rosterNorm.available || !username) return null;
  const uname = String(username).trim().toLowerCase();
  const row = rosterNorm.rows.find((r) => r.username === uname || r.name.toLowerCase() === uname);
  if (!row) return null;

  const now = getIstNow();
  const curDay = now.getDate();
  const curMin = now.getHours() * 60 + now.getMinutes();
  const todayCode = row.shifts[curDay] || '';
  const todaySpec = SHIFT_TIMINGS[todayCode];

  if (todaySpec) {
    const isOvernight = todaySpec.endMin < todaySpec.startMin;
    const inShift = isOvernight
      ? (curMin >= todaySpec.startMin || curMin < todaySpec.endMin)
      : (curMin >= todaySpec.startMin && curMin < todaySpec.endMin);
    if (inShift) {
      let minsLeft = todaySpec.endMin - curMin;
      if (minsLeft < 0) minsLeft += 1440;
      return {
        state: 'On Duty Now',
        code: todayCode,
        label: todaySpec.label,
        window: `${todaySpec.start}–${todaySpec.end} IST`,
        countdown: `${Math.floor(minsLeft / 60)}h ${minsLeft % 60}m remaining`
      };
    }
    if (curMin < todaySpec.startMin) {
      const minsUntil = todaySpec.startMin - curMin;
      return {
        state: 'Upcoming Today',
        code: todayCode,
        label: todaySpec.label,
        window: `${todaySpec.start}–${todaySpec.end} IST`,
        countdown: `Starts in ${Math.floor(minsUntil / 60)}h ${minsUntil % 60}m`
      };
    }
  }

  // Look ahead up to 7 days for next working shift
  for (let delta = 1; delta <= 7; delta++) {
    const d = curDay + delta;
    if (d > rosterNorm.totalDays) break;
    const code = row.shifts[d] || '';
    const spec = SHIFT_TIMINGS[code];
    if (spec) {
      return {
        state: delta === 1 ? 'Next Shift Tomorrow' : `Next Shift (Day ${d})`,
        code,
        label: spec.label,
        window: `${spec.start}–${spec.end} IST`,
        countdown: todayCode ? `Today: ${todayCode}` : 'Rest / Off'
      };
    }
  }

  return todayCode
    ? { state: 'Today Status', code: todayCode, label: todayCode === 'OFF' ? 'Weekly Off' : todayCode === 'L' ? 'Approved Leave' : 'Swap Off', window: 'Full day (IST)', countdown: 'No upcoming duty in range' }
    : null;
}
