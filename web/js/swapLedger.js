/**
 * RosterX — Monthly Swap Ledger & Carry-Forward Calculator (swapLedger.js)
 *
 * Pure vanilla ES module computing:
 * - Pair-wise mutual swap balances (A has SW<B> vs B has SW<A>)
 * - Active carried-in pending swaps from the previous month
 * - Highlighted Pending swaps (owed_by -> owed_to) ready to carry forward
 * - Unmapped / legacy SW* codes that don't match an engineer's swap_code
 * - Chronological swap event list with ISO dates
 */

import {
  getEngineerSwapCode,
  isSwapShift,
  normalizeSwapCode,
  resolveEngineerBySwapCode,
  toProperCase
} from './constants.js?v=2.14.1';

export function formatPeriodKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getNextPeriodKey(periodKey) {
  const m = String(periodKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '';
  let y = parseInt(m[1], 10);
  let mo = parseInt(m[2], 10);
  if (mo === 12) return `${y + 1}-01`;
  return `${y}-${String(mo + 1).padStart(2, '0')}`;
}

export function getPrevPeriodKey(periodKey) {
  const m = String(periodKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '';
  let y = parseInt(m[1], 10);
  let mo = parseInt(m[2], 10);
  if (mo === 1) return `${y - 1}-12`;
  return `${y}-${String(mo - 1).padStart(2, '0')}`;
}

export function formatPeriodShort(periodKey) {
  const m = String(periodKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return periodKey || '';
  const dt = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, 1);
  return dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function normalizeIdentity(eng, engineersList = []) {
  const nameRaw = String(eng?.name || eng?.full_name || eng?.username || '').trim();
  const displayName = toProperCase(nameRaw || 'Team Member');
  const uname = String(eng?.username || '').trim().toLowerCase();
  if (uname) {
    return { key: uname, username: uname, name: displayName };
  }
  const matched = Array.isArray(engineersList)
    ? engineersList.find(e => String(e?.name || e?.full_name || '').trim().toLowerCase() === nameRaw.toLowerCase())
    : null;
  if (matched && matched.username) {
    return {
      key: String(matched.username).trim().toLowerCase(),
      username: String(matched.username).trim().toLowerCase(),
      name: toProperCase(matched.name || displayName)
    };
  }
  const slug = nameRaw.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'member';
  return { key: slug, username: slug, name: displayName };
}

/**
 * Build lookup maps for engineers by identity key and combined pool for multi-tier resolution.
 */
function buildPeerLookup(gridRoster = [], engineersList = []) {
  const byKey = new Map();
  const combined = [...(Array.isArray(engineersList) ? engineersList : []), ...(Array.isArray(gridRoster) ? gridRoster : [])];

  combined.forEach(eng => {
    if (!eng) return;
    const role = String(eng.role || '').trim().toLowerCase();
    const id = normalizeIdentity(eng, engineersList);
    const code = normalizeSwapCode(getEngineerSwapCode(eng, engineersList));
    const existing = byKey.get(id.key);
    const entry = {
      key: id.key,
      username: id.username,
      name: id.name,
      role,
      code: existing?.code || code
    };
    if (!existing || (!existing.code && code)) {
      byKey.set(id.key, entry);
    }
  });

  return { byKey, combinedPool: combined };
}

/**
 * Compute full monthly swap ledger including carry-ins and carry-outs.
 */
export function computeMonthSwapLedger({
  year,
  month,
  totalDays,
  gridRoster = [],
  engineersList = [],
  lockedCells = {},
  carriedIn = [],
  carriedOut = []
}) {
  const periodKey = formatPeriodKey(year, month);
  const nextKey = getNextPeriodKey(periodKey);
  const days = Number(totalDays) || new Date(year, month, 0).getDate();
  const { byKey, combinedPool } = buildPeerLookup(gridRoster, engineersList);

  const pairs = new Map();
  const events = [];
  const unmappedSwaps = [];

  const getPairBucket = (aEntry, bEntry) => {
    const [first, second] = aEntry.key < bEntry.key ? [aEntry, bEntry] : [bEntry, aEntry];
    const pKey = `${first.key}|${second.key}`;
    if (!pairs.has(pKey)) {
      pairs.set(pKey, {
        pairKey: pKey,
        first,
        second,
        firstTookFromSecond: [],   // first has SW<second> -> first owes second
        secondTookFromFirst: [],   // second has SW<first> -> second owes first
        carriedInFirstToSecond: [],
        carriedInSecondToFirst: []
      });
    }
    return { bucket: pairs.get(pKey), aIsFirst: aEntry.key === first.key };
  };

  // 1. Scan active grid roster for SW* cells
  (Array.isArray(gridRoster) ? gridRoster : []).forEach((eng, engIndex) => {
    if (!eng || !Array.isArray(eng.shifts)) return;
    const taker = normalizeIdentity(eng, engineersList);
    const takerEntry = byKey.get(taker.key) || { ...taker, code: normalizeSwapCode(getEngineerSwapCode(eng, engineersList)) };

    for (let d = 0; d < days; d++) {
      const raw = eng.shifts[d];
      const code = String(raw || '').trim().toUpperCase();
      if (!isSwapShift(code)) continue;

      const dayNum = d + 1;
      const dateIso = `${year}-${String(month).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const isLocked = Boolean(lockedCells && lockedCells[`${eng.name}_${d}`]);
      const resolved = resolveEngineerBySwapCode(code, combinedPool, takerEntry);
      const isSelf = Boolean(resolved && resolved.isSelf);
      const coverId = resolved && !isSelf ? normalizeIdentity(resolved.engineer, engineersList) : null;
      const coverEntry = coverId
        ? (byKey.get(coverId.key) || { ...coverId, code: normalizeSwapCode(getEngineerSwapCode(resolved.engineer, engineersList)) })
        : null;
      const isMapped = Boolean(coverEntry && !isSelf);

      const ev = {
        source: isMapped ? 'grid' : 'unmapped',
        day: dayNum,
        dayIndex: d,
        engIndex,
        dateIso,
        code,
        normalizedCode: normalizeSwapCode(code),
        matchTier: resolved ? resolved.matchTier : '',
        isLocked,
        isMapped,
        isSelf,
        takerKey: takerEntry.key,
        takerName: takerEntry.name,
        takerRawName: eng.name,
        coverKey: isMapped ? coverEntry.key : '',
        coverName: isMapped ? coverEntry.name : (isSelf ? 'Self (Invalid)' : 'Unknown'),
        coverCode: isMapped ? (coverEntry.code || normalizeSwapCode(code)) : code
      };
      events.push(ev);

      if (!isMapped) {
        unmappedSwaps.push(ev);
        continue;
      }

      const { bucket, aIsFirst } = getPairBucket(takerEntry, coverEntry);
      if (aIsFirst) {
        bucket.firstTookFromSecond.push(ev);
      } else {
        bucket.secondTookFromFirst.push(ev);
      }
    }
  });

  // 2. Fold in carried-in records from previous month
  const carriedInList = Array.isArray(carriedIn) ? carriedIn : [];
  const carriedInPending = [];
  const carriedInSettled = [];

  carriedInList.forEach(item => {
    if (!item || !item.owed_by || !item.owed_to) return;
    const isSettled = String(item.status || '').toLowerCase() === 'settled';
    if (isSettled) {
      carriedInSettled.push(item);
      return;
    }
    carriedInPending.push(item);
    const byEntry = byKey.get(String(item.owed_by).toLowerCase()) || {
      key: String(item.owed_by).toLowerCase(),
      username: String(item.owed_by).toLowerCase(),
      name: toProperCase(item.owed_by_name || item.owed_by),
      code: ''
    };
    const toEntry = byKey.get(String(item.owed_to).toLowerCase()) || {
      key: String(item.owed_to).toLowerCase(),
      username: String(item.owed_to).toLowerCase(),
      name: toProperCase(item.owed_to_name || item.owed_to),
      code: String(item.swap_code || '').toUpperCase()
    };
    const { bucket, aIsFirst } = getPairBucket(byEntry, toEntry);
    if (aIsFirst) {
      bucket.carriedInFirstToSecond.push(item);
    } else {
      bucket.carriedInSecondToFirst.push(item);
    }
  });

  // 3. Map carried-out records for quick lookup by (owed_by|owed_to)
  const carriedOutMap = new Map();
  (Array.isArray(carriedOut) ? carriedOut : []).forEach(item => {
    if (!item || !item.owed_by || !item.owed_to) return;
    const key = `${String(item.owed_by).toLowerCase()}|${String(item.owed_to).toLowerCase()}`;
    carriedOutMap.set(key, item);
  });

  // 4. Evaluate balance per pair
  const pendingPairs = [];
  const balancedPairs = [];

  pairs.forEach(bucket => {
    const ci12 = bucket.carriedInFirstToSecond.reduce((acc, x) => acc + Math.max(1, Number(x.days_count) || 1), 0);
    const ci21 = bucket.carriedInSecondToFirst.reduce((acc, x) => acc + Math.max(1, Number(x.days_count) || 1), 0);
    const total12 = bucket.firstTookFromSecond.length + ci12;
    const total21 = bucket.secondTookFromFirst.length + ci21;
    const net = total12 - total21; // >0 => first owes second; <0 => second owes first

    if (net === 0) {
      balancedPairs.push({
        pairKey: bucket.pairKey,
        first: bucket.first,
        second: bucket.second,
        firstTookCount: bucket.firstTookFromSecond.length,
        secondTookCount: bucket.secondTookFromFirst.length,
        carriedInFirstToSecondCount: ci12,
        carriedInSecondToFirstCount: ci21,
        firstDates: bucket.firstTookFromSecond.map(e => e.dateIso),
        secondDates: bucket.secondTookFromFirst.map(e => e.dateIso)
      });
    } else {
      const owedBy = net > 0 ? bucket.first : bucket.second;
      const owedTo = net > 0 ? bucket.second : bucket.first;
      const pendingDays = Math.abs(net);
      const gridDates = (net > 0 ? bucket.firstTookFromSecond : bucket.secondTookFromFirst).map(e => e.dateIso);
      const carriedInEntries = net > 0 ? bucket.carriedInFirstToSecond : bucket.carriedInSecondToFirst;
      const carriedInDates = carriedInEntries.flatMap(x => Array.isArray(x.source_dates) ? x.source_dates : []);
      const carriedOutDoc = carriedOutMap.get(`${owedBy.key}|${owedTo.key}`) || null;
      const swapCode = owedTo.code || String(getEngineerSwapCode(owedTo.name, engineersList) || '').toUpperCase();

      pendingPairs.push({
        pairKey: bucket.pairKey,
        owedBy,
        owedTo,
        swapCode,
        pendingDays,
        firstTookCount: net > 0 ? bucket.firstTookFromSecond.length : bucket.secondTookFromFirst.length,
        counterTookCount: net > 0 ? bucket.secondTookFromFirst.length : bucket.firstTookFromSecond.length,
        carriedInDays: net > 0 ? ci12 : ci21,
        carriedInEntries,
        sourceDates: Array.from(new Set([...gridDates, ...carriedInDates])).sort(),
        gridDates,
        carriedOutDoc
      });
    }
  });

  pendingPairs.sort((a, b) => b.pendingDays - a.pendingDays || a.owedBy.name.localeCompare(b.owedBy.name));
  balancedPairs.sort((a, b) => a.first.name.localeCompare(b.first.name));
  events.sort((a, b) => a.day - b.day || a.takerName.localeCompare(b.takerName));

  return {
    periodKey,
    nextPeriodKey: nextKey,
    totalSwaps: events.length,
    mappedSwaps: events.length - unmappedSwaps.length,
    balancedPairs,
    pendingPairs,
    unmappedSwaps,
    pendingCount: pendingPairs.length + unmappedSwaps.length,
    pendingDaysTotal: pendingPairs.reduce((acc, p) => acc + p.pendingDays, 0),
    carriedInPending,
    carriedInSettled,
    carriedInTotal: carriedInPending.reduce((acc, x) => acc + Math.max(1, Number(x.days_count) || 1), 0),
    carriedOutMap,
    events
  };
}
