// Copied from web/js/swapLedger.js for /v2/ isolated preview.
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

  // 4. Build directed debt legs (grid swaps + active carried-in entries) and run:
  //    Stage A: Direct mutual pair matching (2-cycles: A <-> B)
  //    Stage B: Shortest-cycle closed cross-swap cancellation (any length >= 3: A -> B -> C -> A)
  //    Stage C: Residual direct pending pairs
  //    Stage D: Open cross-swap chain suggestions (A -> B -> ... -> Z)
  const pairedRows = [];
  const balancedPairs = [];
  const residualEdges = new Map(); // edgeKey ("from|to") -> { from, to, legs: [] }

  const makeCarryInLegs = (item, fromEntry, toEntry) => {
    const count = Math.max(1, Number(item.days_count) || 1);
    const srcDates = Array.isArray(item.source_dates) ? item.source_dates : [];
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push({
        source: 'carried_in',
        day: 0,
        dateIso: srcDates[i] || srcDates[0] || `${item.from_month || ''}`,
        fromMonth: item.from_month || '',
        code: normalizeSwapCode(item.swap_code || toEntry.code || ''),
        isLocked: false,
        isMapped: true,
        isSelf: false,
        isCarryIn: true,
        carryId: item.carry_id || '',
        carryDoc: item,
        takerKey: fromEntry.key,
        takerName: fromEntry.name,
        takerRawName: fromEntry.name,
        coverKey: toEntry.key,
        coverName: toEntry.name,
        coverCode: toEntry.code || normalizeSwapCode(item.swap_code || '')
      });
    }
    return out;
  };

  const addResidualEdge = (fromEntry, toEntry, legList) => {
    if (!legList || legList.length === 0) return;
    const edgeKey = `${fromEntry.key}|${toEntry.key}`;
    if (!residualEdges.has(edgeKey)) {
      residualEdges.set(edgeKey, { from: fromEntry, to: toEntry, legs: [] });
    }
    residualEdges.get(edgeKey).legs.push(...legList);
  };

  // Stage A: Direct mutual pair matching (FIFO within each pair)
  pairs.forEach(bucket => {
    const ci12Legs = bucket.carriedInFirstToSecond.flatMap(item => makeCarryInLegs(item, bucket.first, bucket.second));
    const ci21Legs = bucket.carriedInSecondToFirst.flatMap(item => makeCarryInLegs(item, bucket.second, bucket.first));
    const legs12 = [...ci12Legs, ...bucket.firstTookFromSecond].sort((a, b) => (a.day || 0) - (b.day || 0));
    const legs21 = [...ci21Legs, ...bucket.secondTookFromFirst].sort((a, b) => (a.day || 0) - (b.day || 0));

    const matchCount = Math.min(legs12.length, legs21.length);
    for (let i = 0; i < matchCount; i++) {
      pairedRows.push({
        matchType: 'direct',
        status: 'balanced',
        left: legs12[i],
        right: legs21[i],
        cycleId: null,
        cycleLength: 2,
        cycleSummary: '',
        carriedOutDoc: null
      });
    }

    const rem12 = legs12.slice(matchCount);
    const rem21 = legs21.slice(matchCount);
    if (rem12.length > 0) addResidualEdge(bucket.first, bucket.second, rem12);
    if (rem21.length > 0) addResidualEdge(bucket.second, bucket.first, rem21);

    if (rem12.length === 0 && rem21.length === 0) {
      balancedPairs.push({
        pairKey: bucket.pairKey,
        first: bucket.first,
        second: bucket.second,
        firstTookCount: bucket.firstTookFromSecond.length,
        secondTookCount: bucket.secondTookFromFirst.length,
        carriedInFirstToSecondCount: ci12Legs.length,
        carriedInSecondToFirstCount: ci21Legs.length,
        firstDates: bucket.firstTookFromSecond.map(e => e.dateIso),
        secondDates: bucket.secondTookFromFirst.map(e => e.dateIso)
      });
    }
  });

  // Helper: build adjacency list from residualEdges with non-empty legs
  const buildAdjacency = () => {
    const adj = new Map();
    const nodes = new Map();
    residualEdges.forEach((edge) => {
      if (edge.legs.length === 0) return;
      nodes.set(edge.from.key, edge.from);
      nodes.set(edge.to.key, edge.to);
      if (!adj.has(edge.from.key)) adj.set(edge.from.key, []);
      adj.get(edge.from.key).push(edge.to.key);
    });
    return { adj, nodes };
  };

  // Helper: find shortest directed cycle (length >= 3) via BFS
  const findShortestCycle = () => {
    const { adj, nodes } = buildAdjacency();
    const nodeKeys = Array.from(nodes.keys()).sort();
    let bestCycle = null;

    for (const start of nodeKeys) {
      const neighbors = adj.get(start) || [];
      for (const firstNext of neighbors) {
        if (firstNext === start) continue;
        // BFS from firstNext looking for a path back to start
        const queue = [[firstNext]];
        const visited = new Set([firstNext]);
        while (queue.length > 0) {
          const path = queue.shift();
          const curr = path[path.length - 1];
          if (bestCycle && path.length + 1 >= bestCycle.length) continue;
          const nexts = adj.get(curr) || [];
          for (const nxt of nexts) {
            if (nxt === start && path.length >= 2) {
              const candidate = [start, ...path];
              if (!bestCycle || candidate.length < bestCycle.length) {
                bestCycle = candidate;
              }
              continue;
            }
            if (!visited.has(nxt) && nxt !== start && !path.includes(nxt)) {
              visited.add(nxt);
              queue.push([...path, nxt]);
            }
          }
        }
      }
    }
    return bestCycle ? { path: bestCycle, nodes } : null;
  };

  // Stage B: Cancel all closed cross-swap cycles (any length >= 3)
  const crossSwapCycles = [];
  let cycleCounter = 0;
  while (cycleCounter < 50) {
    const found = findShortestCycle();
    if (!found) break;
    cycleCounter += 1;
    const { path, nodes } = found;
    const cycleId = `cx_${periodKey}_${cycleCounter}`;
    const cycleLegs = [];
    const cycleNodes = path.map(k => nodes.get(k));

    for (let i = 0; i < path.length; i++) {
      const fromK = path[i];
      const toK = path[(i + 1) % path.length];
      const edge = residualEdges.get(`${fromK}|${toK}`);
      if (!edge || edge.legs.length === 0) break;
      cycleLegs.push(edge.legs.shift());
    }
    if (cycleLegs.length !== path.length) break;

    const cycleSummary = [...cycleNodes.map(n => n.name.split(' ')[0]), cycleNodes[0].name.split(' ')[0]].join(' → ');
    const cycleObj = {
      cycleId,
      length: cycleLegs.length,
      nodes: cycleNodes,
      legs: cycleLegs,
      summary: cycleSummary,
      fullSummary: [...cycleNodes.map(n => n.name), cycleNodes[0].name].join(' → ')
    };
    crossSwapCycles.push(cycleObj);

    // Pair each cycle leg side-by-side with the next compensating leg in the cycle
    for (let i = 0; i < cycleLegs.length; i++) {
      const leg = cycleLegs[i];
      const nextLeg = cycleLegs[(i + 1) % cycleLegs.length];
      pairedRows.push({
        matchType: 'cross_swap',
        status: 'cross_swap',
        left: leg,
        right: nextLeg,
        cycleId,
        cycleLength: cycleLegs.length,
        cycleSummary,
        carriedOutDoc: null
      });
    }
  }

  // Stage C: Remaining unmatched legs form residual pendingPairs
  const pendingPairs = [];
  residualEdges.forEach((edge) => {
    if (edge.legs.length === 0) return;
    const owedBy = edge.from;
    const owedTo = edge.to;
    const gridLegs = edge.legs.filter(l => !l.isCarryIn);
    const carryInLegs = edge.legs.filter(l => l.isCarryIn);
    const carriedInEntries = [];
    const seenCarryIds = new Set();
    carryInLegs.forEach(l => {
      if (l.carryDoc && !seenCarryIds.has(l.carryId)) {
        seenCarryIds.add(l.carryId);
        carriedInEntries.push(l.carryDoc);
      }
    });

    const pairKey = [owedBy.key, owedTo.key].sort().join('|');
    const bucket = pairs.get(pairKey);
    const isFirstToSecond = bucket ? bucket.first.key === owedBy.key : true;
    const firstTookCount = bucket
      ? (isFirstToSecond ? bucket.firstTookFromSecond.length : bucket.secondTookFromFirst.length)
      : gridLegs.length;
    const counterTookCount = bucket
      ? (isFirstToSecond ? bucket.secondTookFromFirst.length : bucket.firstTookFromSecond.length)
      : 0;
    const gridDates = gridLegs.map(e => e.dateIso).filter(Boolean);
    const carryInDates = carryInLegs.map(e => e.dateIso).filter(Boolean);
    const carriedOutDoc = carriedOutMap.get(`${owedBy.key}|${owedTo.key}`) || null;
    const swapCode = owedTo.code || normalizeSwapCode(getEngineerSwapCode(owedTo.name, engineersList));

    pendingPairs.push({
      pairKey,
      owedBy,
      owedTo,
      swapCode,
      pendingDays: edge.legs.length,
      firstTookCount,
      counterTookCount,
      carriedInDays: carryInLegs.length,
      carriedInEntries,
      sourceDates: Array.from(new Set([...gridDates, ...carryInDates])).sort(),
      gridDates,
      carriedOutDoc
    });

    edge.legs.forEach(leg => {
      pairedRows.push({
        matchType: 'pending',
        status: carriedOutDoc ? 'carried_out' : 'pending',
        left: leg,
        right: null,
        owedBy,
        owedTo,
        cycleId: null,
        cycleLength: 0,
        cycleSummary: '',
        carriedOutDoc
      });
    });
  });

  // Stage D: Detect open cross-swap chain suggestions (A -> B -> ... -> Z) on the residual DAG
  const crossSwapSuggestions = [];
  const { adj: dagAdj, nodes: dagNodes } = buildAdjacency();
  const seenSuggestionKeys = new Set();
  const MAX_CHAIN_NODES = 6;
  const MAX_SUGGESTIONS = 12;

  const findChainsFrom = (path) => {
    if (crossSwapSuggestions.length >= MAX_SUGGESTIONS) return;
    const currKey = path[path.length - 1];
    const nexts = dagAdj.get(currKey) || [];
    for (const nxt of nexts) {
      if (path.includes(nxt)) continue;
      const newPath = [...path, nxt];
      if (newPath.length >= 3) {
        const startKey = newPath[0];
        const endKey = newPath[newPath.length - 1];
        const sugKey = `${startKey}|${endKey}|${newPath.join('>')}`;
        // Skip if there's already a direct pending edge or duplicate suggestion for the exact same chain
        if (!seenSuggestionKeys.has(sugKey) && !residualEdges.has(`${startKey}|${endKey}`)) {
          seenSuggestionKeys.add(sugKey);
          const chainEdges = [];
          let minDays = Infinity;
          for (let i = 0; i < newPath.length - 1; i++) {
            const e = residualEdges.get(`${newPath[i]}|${newPath[i + 1]}`);
            if (e && e.legs.length > 0) {
              chainEdges.push({ from: e.from, to: e.to, days: e.legs.length, legs: e.legs });
              minDays = Math.min(minDays, e.legs.length);
            }
          }
          if (chainEdges.length === newPath.length - 1 && minDays >= 1 && minDays < Infinity) {
            const fromEntry = dagNodes.get(startKey);
            const toEntry = dagNodes.get(endKey);
            const chainNodes = newPath.map(k => dagNodes.get(k));
            const chainShort = chainNodes.map(n => n.name.split(' ')[0]).join(' → ');
            const chainFull = chainNodes.map(n => n.name).join(' → ');
            const sourceDates = Array.from(new Set(chainEdges.flatMap(ce => ce.legs.map(l => l.dateIso).filter(Boolean)))).sort();
            const carriedOutDoc = carriedOutMap.get(`${fromEntry.key}|${toEntry.key}`) || null;
            crossSwapSuggestions.push({
              suggestionKey: `${startKey}|${endKey}`,
              owedBy: fromEntry,
              owedTo: toEntry,
              swapCode: toEntry.code || normalizeSwapCode(getEngineerSwapCode(toEntry.name, engineersList)),
              transferDays: minDays,
              hopCount: chainEdges.length,
              chainNodes,
              chainEdges,
              chainShort,
              chainFull,
              sourceDates,
              carriedOutDoc
            });
          }
        }
      }
      if (newPath.length < MAX_CHAIN_NODES && crossSwapSuggestions.length < MAX_SUGGESTIONS) {
        findChainsFrom(newPath);
      }
    }
  };

  // Prefer shorter chains (2-hop A -> B -> C first)
  Array.from(dagNodes.keys()).sort().forEach(startKey => findChainsFrom([startKey]));
  crossSwapSuggestions.sort((a, b) => a.hopCount - b.hopCount || b.transferDays - a.transferDays || a.owedBy.name.localeCompare(b.owedBy.name));

  // Deduplicate suggestions that recommend the same (owedBy -> owedTo) endpoint pair (keep shortest hop)
  const uniqueSuggestions = [];
  const seenEndpoints = new Set();
  for (const s of crossSwapSuggestions) {
    if (seenEndpoints.has(s.suggestionKey)) continue;
    seenEndpoints.add(s.suggestionKey);
    uniqueSuggestions.push(s);
  }

  // Stage E: Add unmapped / self-reference swaps into pairedRows
  unmappedSwaps.forEach(ev => {
    pairedRows.push({
      matchType: 'unmapped',
      status: 'unmapped',
      left: ev,
      right: null,
      cycleId: null,
      cycleLength: 0,
      cycleSummary: '',
      carriedOutDoc: null
    });
  });

  // Sort pairedRows chronologically by left event date, then engineer name
  pairedRows.sort((a, b) => {
    const dA = String(a.left?.dateIso || '');
    const dB = String(b.left?.dateIso || '');
    if (dA !== dB) return dA.localeCompare(dB);
    return String(a.left?.takerName || '').localeCompare(String(b.left?.takerName || ''));
  });

  pendingPairs.sort((a, b) => b.pendingDays - a.pendingDays || a.owedBy.name.localeCompare(b.owedBy.name));
  balancedPairs.sort((a, b) => a.first.name.localeCompare(b.first.name));
  events.sort((a, b) => a.day - b.day || a.takerName.localeCompare(b.takerName));

  // Build fulfilled carry-in OFF credit map for `owed_to` (receiver) only:
  // Credits +1 for each carried-in leg fulfilled in the current month via direct match or closed cross-swap cycle.
  const fulfilledCarryInCredits = {};
  const fulfilledCarryInCreditsByName = {};
  const seenCarryLegs = new Set();
  const recordCarryLegCredit = (leg) => {
    if (!leg || !leg.isCarryIn || seenCarryLegs.has(leg)) return;
    seenCarryLegs.add(leg);
    const key = String(leg.coverKey || '').trim().toLowerCase();
    const nameKey = String(leg.coverName || '').trim().toLowerCase();
    if (key) {
      fulfilledCarryInCredits[key] = (fulfilledCarryInCredits[key] || 0) + 1;
    }
    if (nameKey) {
      fulfilledCarryInCreditsByName[nameKey] = (fulfilledCarryInCreditsByName[nameKey] || 0) + 1;
    }
  };
  pairedRows.forEach(row => {
    if (row.matchType !== 'direct' && row.matchType !== 'cross_swap') return;
    recordCarryLegCredit(row.left);
    recordCarryLegCredit(row.right);
  });

  return {
    periodKey,
    nextPeriodKey: nextKey,
    totalSwaps: events.length,
    mappedSwaps: events.length - unmappedSwaps.length,
    balancedPairs,
    crossSwapCycles,
    crossSwapSuggestions: uniqueSuggestions,
    pairedRows,
    pendingPairs,
    unmappedSwaps,
    pendingCount: pendingPairs.length + unmappedSwaps.length,
    pendingDaysTotal: pendingPairs.reduce((acc, p) => acc + p.pendingDays, 0),
    carriedInPending,
    carriedInSettled,
    carriedInTotal: carriedInPending.reduce((acc, x) => acc + Math.max(1, Number(x.days_count) || 1), 0),
    carriedOutMap,
    fulfilledCarryInCredits,
    fulfilledCarryInCreditsByName,
    events
  };
}

/**
 * Lookup fulfilled carry-in OFF credit (+days) for an engineer (`owed_to` receiver) from a computed swap ledger.
 */
export function getFulfilledCarryInCredit(ledger, eng) {
  if (!ledger || !eng) return 0;
  const u = String(eng.username || '').trim().toLowerCase();
  const n = String(eng.name || eng.full_name || '').trim().toLowerCase();
  if (u && ledger.fulfilledCarryInCredits && Number(ledger.fulfilledCarryInCredits[u]) > 0) {
    return Number(ledger.fulfilledCarryInCredits[u]);
  }
  if (n && ledger.fulfilledCarryInCreditsByName && Number(ledger.fulfilledCarryInCreditsByName[n]) > 0) {
    return Number(ledger.fulfilledCarryInCreditsByName[n]);
  }
  return 0;
}

const DUTY_SHIFTS = new Set(['FS', 'FG', 'G', 'SG', 'SS', 'NS']);
const DAYTIME_SHIFTS = new Set(['FS', 'FG', 'G', 'SG', 'SS']);

/**
 * Find candidate dates in the given month to execute a cross-swap closing an open chain
 * (A -> B -> ... -> C, where A = owedBy owes C = owedTo).
 *
 * To close the cycle (adding edge C -> A so everyone balances to 0):
 * - C (`owedTo`) takes OFF using SW<A>
 * - A (`owedBy`) covers C's original duty shift (`Sc`)
 *
 * Includes BOTH:
 * 1. `off_coverage`: A is currently OFF (zero coverage loss, ranked first)
 * 2. `shift_trade`: A is on a different unlocked duty shift `Sa` (shows exact coverage delta)
 */
export function findCrossSwapCandidateDates({
  owedBy,
  owedTo,
  gridRoster = [],
  engineersList = [],
  year,
  month,
  totalDays,
  lockedCells = {},
  constraints = {}
}) {
  if (!owedBy || !owedTo || !Array.isArray(gridRoster) || gridRoster.length === 0) {
    return { candidates: [], takerSwapCode: '', takerRowIndex: -1, coverRowIndex: -1, takerName: '', coverName: '' };
  }

  const days = Number(totalDays) || new Date(year, month, 0).getDate();
  const findRowIdx = (entry) => {
    const k = String(entry.key || entry.username || '').trim().toLowerCase();
    const n = String(entry.name || '').trim().toLowerCase();
    return gridRoster.findIndex(r => {
      if (!r) return false;
      const ru = String(r.username || '').trim().toLowerCase();
      const rn = String(r.name || '').trim().toLowerCase();
      return (k && ru === k) || (n && rn === n) || (k && rn === k);
    });
  };

  // Remember: to close chain A -> B -> C, C (owedTo) takes SW<A> and A (owedBy) covers C's shift
  const takerRowIndex = findRowIdx(owedTo);
  const coverRowIndex = findRowIdx(owedBy);
  if (takerRowIndex < 0 || coverRowIndex < 0 || takerRowIndex === coverRowIndex) {
    return { candidates: [], takerSwapCode: '', takerRowIndex, coverRowIndex, takerName: owedTo.name || '', coverName: owedBy.name || '' };
  }

  const takerRow = gridRoster[takerRowIndex];
  const coverRow = gridRoster[coverRowIndex];
  const coverMeta = (Array.isArray(engineersList) ? engineersList : []).find(e => {
    if (!e) return false;
    const cu = String(coverRow.username || '').trim().toLowerCase();
    const cn = String(coverRow.name || '').trim().toLowerCase();
    const eu = String(e.username || '').trim().toLowerCase();
    const en = String(e.name || e.full_name || '').trim().toLowerCase();
    return (cu && eu === cu) || (cn && en === cn);
  }) || null;
  const takerSwapCode = normalizeSwapCode(getEngineerSwapCode(coverMeta || coverRow.name || owedBy.name, engineersList));

  const isCellLocked = (engName, dayIdx) => {
    if (!lockedCells || !engName) return false;
    const dayNum = dayIdx + 1;
    if (lockedCells[engName] && lockedCells[engName][dayNum]) return true;
    return Boolean(lockedCells[`${engName}_${dayIdx}`]);
  };

  const getShift = (row, idx) => {
    if (!row || !Array.isArray(row.shifts) || idx < 0 || idx >= days) return '';
    return String(row.shifts[idx] || '').trim().toUpperCase();
  };

  const minNight = Math.max(0, Number(constraints?.nightHeadcount ?? 1));
  const minFs = Math.max(0, Number(constraints?.fsMin ?? 1));
  const minSs = Math.max(0, Number(constraints?.ssMin ?? 1));
  const minDayOverlap = Math.max(0, Number(constraints?.daytimeOverlapMin ?? 3));
  const maxConsec = Math.max(1, Number(constraints?.maxConsecutiveDays ?? 6));
  const postNightRest = Math.max(1, Number(constraints?.postNightRestDays ?? 2));

  const calcConsecutiveIfWorking = (row, dayIdx) => {
    let left = 0;
    for (let i = dayIdx - 1; i >= 0; i--) {
      if (DUTY_SHIFTS.has(getShift(row, i))) left++;
      else break;
    }
    let right = 0;
    for (let i = dayIdx + 1; i < days; i++) {
      if (DUTY_SHIFTS.has(getShift(row, i))) right++;
      else break;
    }
    return left + 1 + right;
  };

  const violatesPostNightRest = (row, dayIdx, newShift) => {
    if (!DAYTIME_SHIFTS.has(newShift)) return false;
    for (let back = 1; back <= postNightRest; back++) {
      if (getShift(row, dayIdx - back) === 'NS') return true;
    }
    return false;
  };

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const candidates = [];

  for (let d = 0; d < days; d++) {
    const dayNum = d + 1;
    const dateIso = `${year}-${String(month).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const weekday = dayNames[new Date(year, month - 1, dayNum).getDay()] || '';

    if (isCellLocked(takerRow.name, d) || isCellLocked(coverRow.name, d)) continue;

    const takerShift = getShift(takerRow, d);
    const coverShift = getShift(coverRow, d);

    // Taker (C) must be working a duty shift so A can cover it
    if (!DUTY_SHIFTS.has(takerShift)) continue;

    const isOffCover = coverShift === 'OFF';
    const isShiftTrade = DUTY_SHIFTS.has(coverShift) && coverShift !== takerShift;
    if (!isOffCover && !isShiftTrade) continue;

    const warnings = [];
    const restRisk = violatesPostNightRest(coverRow, d, takerShift);
    if (restRisk) warnings.push('Post-night rest');

    let consecCount = 0;
    if (isOffCover) {
      consecCount = calcConsecutiveIfWorking(coverRow, d);
      if (consecCount > maxConsec) warnings.push(`${consecCount}d streak`);
    }

    const deltas = [];
    let coverageCaution = false;
    if (isShiftTrade) {
      // Count shifts on day d before swap
      const counts = { FS: 0, FG: 0, G: 0, SG: 0, SS: 0, NS: 0, DAY: 0 };
      gridRoster.forEach(r => {
        const s = getShift(r, d);
        if (s in counts) counts[s]++;
        if (DAYTIME_SHIFTS.has(s)) counts.DAY++;
      });
      const before = counts[coverShift];
      const after = before - 1;
      const minForShift = coverShift === 'NS' ? minNight : (coverShift === 'FS' ? minFs : (coverShift === 'SS' ? minSs : 0));
      const droppedBelow = minForShift > 0 && after < minForShift;
      if (droppedBelow) coverageCaution = true;
      deltas.push({ code: coverShift, before, after, belowMin: droppedBelow });

      // If cover leaves NS/DAY for a different bucket, show DAY delta if it changed
      if (DAYTIME_SHIFTS.has(coverShift) && !DAYTIME_SHIFTS.has(takerShift)) {
        const dayAfter = counts.DAY - 1;
        const dayBelow = dayAfter < minDayOverlap;
        if (dayBelow) coverageCaution = true;
        deltas.push({ code: 'DAY', before: counts.DAY, after: dayAfter, belowMin: dayBelow });
      }
      if (droppedBelow) {
        warnings.push(`${coverShift} ${before}→${after}`);
      } else {
        warnings.push(`${coverShift} ${before}→${after}`);
      }
    }

    const isSafe = !restRisk && !coverageCaution && (isOffCover ? consecCount <= maxConsec : true);
    const impactLabel = isOffCover
      ? (warnings.length === 0 ? 'Safe · 0 loss' : warnings.join(' · '))
      : (coverageCaution ? `Caution · ${deltas.map(x => `${x.code} ${x.before}→${x.after}`).join(', ')}` : `OK · ${deltas.map(x => `${x.code} ${x.before}→${x.after}`).join(', ')}`);

    candidates.push({
      day: dayNum,
      dayIndex: d,
      dateIso,
      weekday,
      type: isOffCover ? 'off_coverage' : 'shift_trade',
      takerRowIndex,
      coverRowIndex,
      takerName: toProperCase(takerRow.name || owedTo.name),
      takerRawName: takerRow.name,
      coverName: toProperCase(coverRow.name || owedBy.name),
      coverRawName: coverRow.name,
      takerBefore: takerShift,
      takerAfter: takerSwapCode,
      coverBefore: coverShift,
      coverAfter: takerShift,
      level: isSafe ? 'safe' : 'caution',
      impactLabel,
      deltas,
      warnings,
      score: (isOffCover ? 0 : 100) + (isSafe ? 0 : 50) + (restRisk ? 25 : 0) + (coverageCaution ? 20 : 0) + warnings.length * 5
    });
  }

  candidates.sort((a, b) => a.score - b.score || a.day - b.day);

  return {
    candidates,
    takerSwapCode,
    takerRowIndex,
    coverRowIndex,
    takerName: toProperCase(takerRow.name || owedTo.name),
    coverName: toProperCase(coverRow.name || owedBy.name)
  };
}

