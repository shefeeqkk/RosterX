/**

 * RosterX — Dynamic Admin Engine & AI Smart Roster Generator

 * Master Grid Controller & Feature Integration

 * 

 * Implements:

 * - Module A: Engineer Directory & Lifecycle Management (CRUD, Status, Join/Resign Dates, Weekly Offs)

 * - Module B: Editable Operational Constraints & Shift Engine (Headcounts, Rest Guards, Custom Directives)

 * - Module C: Shift Codes & Reference Timings (Exact Palette, Rest Windows)

 * - Module D: Smart Swaps, Re-swaps & "Swap-First" Policy (Pre-Locked Mutual Swaps & AI-Arbitrated Absences)

 * - Gemini AI Integration: Structured Output JSON Schema & Deterministic Fallback Engine

 * - Zero-Hardcoding: All data dynamic and persisted via localStorage & MongoDB Atlas M0

 */



import { 

  SHIFTS, 

  DEFAULT_CONSTRAINTS, 

  DEFAULT_ENGINEERS, 

  shiftsArrayToMap, 

  shiftsMapToArray,

  getWeekOffSortScore,

  sortEngineersByWeekOffs,

  getEngineerOrderWeight,

  getEngineerSwapCode,

  isSwapShift,

  isOffCategory,

  toProperCase

} from './constants.js?v=2.14.1';

import { RosterAiEngine } from './rosterAiEngine.js?v=2.12.2';

import { RosterAiAssistant } from './rosterAiAssistant.js?v=2.12.2';
import { AtlasService } from './atlasService.js?v=2.14.0';
import { ExcelService } from './excelService.js?v=2.14.1';
import {
  computeMonthSwapLedger,
  findCrossSwapCandidateDates,
  formatPeriodShort,
  getFulfilledCarryInCredit,
  getNextPeriodKey,
  getPrevPeriodKey
} from './swapLedger.js?v=2.16.1';
import { initGlobalModalGuard } from './modalGuard.js?v=2.15.3';
import { 
  currentPeriodKey, 
  parsePeriodKey, 
  daysInMonth, 
  monthLabel, 
  monthNames, 
  periodRange, 
  populatePeriodSelect,
  todayFormatted,
  getIstNow
} from './dateUtils.js';
import { themeController } from './themeController.js?v=2.0.5';
import { broadcastController } from './broadcastController.js?v=2.13.0';
import { registerPwaServiceWorker, mountIosInstallBanner } from './pwaHelper.js?v=2.0.5';
import { MobileNavShell, consumeDeepLinkHash } from './mobileNavShell.js?v=2.0.5';
import { SwipeTabController } from './swipeTabController.js?v=2.5.1';
import { CredentialTrackerController } from './credentialTracker.js?v=2.13.0';
import { LeaveApprovalsController } from './leaveController.js?v=2.13.0';
import { ShiftGeneratorController } from './shiftGenerator.js?v=2.12.2';
import {
  announceLoading,
  setBusy,
  triggerReveal,
  renderRadarSkeleton,
  renderRuleAuditSkeleton,
  renderAuditStreamSkeleton,
  renderTeamDirectorySkeleton,
  renderRosterMatrixSkeleton,
  renderDashboardFullSkeleton
} from './skeleton.js?v=2.22.0';
import {
  computeDashboardKpis,
  computeCoverageSeries,
  computeEngineerWorkload,
  animateCountUp,
  renderCoverageTrendChart,
  renderWorkloadMatrix
} from './dashboardAnalytics.js?v=2.22.0';
import { UsersPanelController } from './usersPanel.js?v=2.22.0';
import { CommandSearchController } from './commandSearch.js?v=2.23.0';

if (typeof window !== 'undefined') window.ExcelService = ExcelService;

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const STORAGE_KEYS = {
  ENGINEERS_LIST: 'rosterx_engineers_list',
  CONSTRAINTS: 'rosterx_constraints',
  MANUAL_SWAPS: 'rosterx_manual_swaps',
  ABSENCE_REQUESTS: 'rosterx_absence_requests',
  LOCKED_CELLS: 'rosterx_locked_cells',
  GRID_ROSTER_PREFIX: 'rosterx_grid_roster_',
  GENERATED_OR_IMPORTED_MONTHS: 'rosterx_generated_or_imported_months'
};

class RosterXApp {
  constructor() {
    if (typeof window !== 'undefined') window.rosterApp = this;

    this.atlasService = new AtlasService();
    this.aiEngine = new RosterAiEngine();
    this.aiAssistant = new RosterAiAssistant(this);
    this.shiftGenerator = new ShiftGeneratorController(this);
    this.activeTab = 'dashboard';
    this.diagnosticsLogsCollapsed = false;
    this.diagnosticsLogInterval = null;



    // Determine current real year & month dynamically via dateUtils
    const _curPeriod = currentPeriodKey();
    const { year: _initYear, month: _initMonth } = parsePeriodKey(_curPeriod);
    const _initDays = daysInMonth(_initYear, _initMonth);

    // Load dynamic state
    this.state = {
      currentYear: _initYear,
      currentMonth: _initMonth, // Dynamically open current real month (e.g. November 2026)
      totalDays: _initDays,



      // Module A: Dynamic Engineer Directory

      engineersList: this.loadEngineersList(),



      // Current Grid Rows: [{ id, name, shifts: [...], status, role }]

      gridRoster: [],
      undoStack: [],
      redoStack: [],



      // Module B: Dynamic Operational Constraints

      constraints: this.loadConstraints(),



      // Module D: Dynamic Swaps & Absences

      manualSwaps: this.loadManualSwaps(),

      absenceRequests: this.loadAbsenceRequests(),



      // Cell Locks: { [engineerName]: { [day]: true } }

      lockedCells: this.loadLockedCells(),



      activeCell: null, // { engIndex, dayIndex }

      filterTerm: '',

      generatedDraft: null,

      auditState: null,



      // Shift Visibility Filter (Set of visible shift categories: SW, OFF, NS, FS, FG, G, SG, SS, L, OTHER)

      visibleShifts: new Set(['SW', 'OFF', 'NS', 'FS', 'FG', 'G', 'SG', 'SS', 'L', 'OTHER'])

    };



    this.dom = {};

  }



  isMonthImportedOrGenerated(monthKey) {

    if (typeof localStorage === 'undefined' || !monthKey) return false;

    try {

      const set = JSON.parse(localStorage.getItem(STORAGE_KEYS.GENERATED_OR_IMPORTED_MONTHS) || '[]');

      return Array.isArray(set) && set.includes(monthKey);

    } catch (e) {

      return false;

    }

  }



  markMonthAsImportedOrGenerated(monthKey) {

    if (typeof localStorage === 'undefined' || !monthKey) return;

    try {

      const set = JSON.parse(localStorage.getItem(STORAGE_KEYS.GENERATED_OR_IMPORTED_MONTHS) || '[]');

      if (!set.includes(monthKey)) {

        set.push(monthKey);

        localStorage.setItem(STORAGE_KEYS.GENERATED_OR_IMPORTED_MONTHS, JSON.stringify(set));

      }

    } catch (e) {

      console.error('Failed to mark month', e);

    }

  }



  // --- Dynamic Storage Loaders & Week-off Sorting Helpers ---

  _findEngineerMeta(eng) {
    if (!eng || !this.state || !Array.isArray(this.state.engineersList)) return null;
    if (typeof eng === 'string') {
      const target = eng.trim().toLowerCase();
      if (!target) return null;
      return this.state.engineersList.find(x =>
        String(x.name || '').trim().toLowerCase() === target ||
        String(x.full_name || '').trim().toLowerCase() === target ||
        String(x.username || '').trim().toLowerCase() === target ||
        String(x.id || '').trim().toLowerCase() === target
      ) || null;
    }
    const engId = String(eng.id || '').trim().toLowerCase();
    const engUname = String(eng.username || eng.id || '').trim().toLowerCase();
    const engName = String(eng.name || eng.full_name || '').trim().toLowerCase();
    return this.state.engineersList.find(x => {
      const xId = String(x.id || '').trim().toLowerCase();
      const xUname = String(x.username || x.id || '').trim().toLowerCase();
      const xName = String(x.name || '').trim().toLowerCase();
      const xFull = String(x.full_name || '').trim().toLowerCase();
      return (engId && xId && xId === engId) ||
        (engUname && xUname && xUname === engUname) ||
        (engName && ((xName && xName === engName) || (xFull && xFull === engName)));
    }) || null;
  }

  _computeExpectedMonthlyOffs(eng, year, month1Based, totalDays) {
    const meta = this._findEngineerMeta(eng) || eng || {};
    const offs = (Array.isArray(meta.default_weekly_offs) && meta.default_weekly_offs.length > 0)
      ? meta.default_weekly_offs
      : this.getEngineerWeekOffs(meta);
    const role = String(meta.role || eng?.role || '').trim().toLowerCase();
    const pattern = String(meta.apprentice_off_pattern || eng?.apprentice_off_pattern || 'alternating').trim().toLowerCase();
    const isAppr = (role === 'apprentice');
    const isApprAlt = isAppr && (pattern === 'alternating');
    const isApprFixed = isAppr && (pattern === 'fixed_2');

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
    for (let d = 1; d <= totalDays; d++) {
      weekdayCounts[new Date(year, month1Based - 1, d).getDay()]++;
    }

    let expectedOffs = 0;
    const details = [];
    if (isApprAlt) {
      // Apprentice alternating schedule: Week 1: 2d, Week 2: 1d, Week 3: 2d, Week 4: 1d (6 days total)
      const primaryDow = offs[0] ? dayNames.findIndex(n => n.toUpperCase().startsWith(String(offs[0]).toUpperCase().trim().slice(0, 3))) : -1;
      const secondaryDow = offs[1] ? dayNames.findIndex(n => n.toUpperCase().startsWith(String(offs[1]).toUpperCase().trim().slice(0, 3))) : -1;
      for (let dayNum = 1; dayNum <= Math.min(28, totalDays); dayNum++) {
        const dow = new Date(year, month1Based - 1, dayNum).getDay();
        const weekIdx = Math.floor((dayNum - 1) / 7) + 1;
        const isTwoDayWeek = (weekIdx % 2 !== 0);
        if (dow === primaryDow || (isTwoDayWeek && dow === secondaryDow)) {
          expectedOffs++;
        }
      }
      details.push('Alt: W1(2d)+W2(1d)+W3(2d)+W4(1d) = 6 OFF');
    } else {
      offs.forEach(dayStr => {
        const dClean = String(dayStr).toUpperCase().trim();
        const dIdx = dayNames.findIndex(n => n.toUpperCase().startsWith(dClean.slice(0, 3)));
        if (dIdx !== -1) {
          const cnt = weekdayCounts[dIdx];
          expectedOffs += cnt;
          details.push(`${cnt} ${dayNames[dIdx].slice(0, 3)}s`);
        }
      });
    }

    return { meta, offs, expectedOffs, details, isAppr, isApprAlt, isApprFixed, dayNames, weekdayCounts };
  }

  getEngineerWeekOffs(eng) {
    if (eng && eng.default_weekly_offs && Array.isArray(eng.default_weekly_offs) && eng.default_weekly_offs.length > 0) {
      return eng.default_weekly_offs;
    }
    const meta = this._findEngineerMeta(eng);
    return meta?.default_weekly_offs || [];
  }

  getEngineerRole(eng) {
    if (!eng) return 'engineer';
    if (eng.role) return String(eng.role).toLowerCase().trim();
    const meta = this._findEngineerMeta(eng);
    return meta?.role ? String(meta.role).toLowerCase().trim() : 'engineer';
  }

  sortEngineersByWeekOffs(list) {
    return sortEngineersByWeekOffs(list, (e) => this.getEngineerWeekOffs(e), (e) => this.getEngineerRole(e));
  }

  sortGridRosterByWeekOffs(grid) {
    return sortEngineersByWeekOffs(grid, (e) => this.getEngineerWeekOffs(e), (e) => this.getEngineerRole(e));
  }

  isLeadershipAccount(eng) {
    if (!eng) return false;
    const def = (this.state && this.state.engineersList ? this.state.engineersList.find(x => x.name === eng.name || x.id === eng.id || x.username === eng.username) : null) || {};
    const role = String(def.role || eng.role || '').trim().toLowerCase();
    const u = String(def.username || eng.username || '').trim().toLowerCase();
    const n = String(def.name || eng.name || '').trim().toLowerCase();
    return role === 'admin' || role === 'manager' || u === 'admin' || u === 'manager' || u === 'administrator' || u === 'sysadmin' ||
           n === 'administrator' || n === 'admin' || n === 'manager' || n.includes('administrator') || n.includes('system admin');
  }

  isEngineerResignedForPeriod(eng, year = this.state.currentYear, month = this.state.currentMonth) {
    if (!eng) return false;
    const def = (this.state && this.state.engineersList ? this.state.engineersList.find(x => x.name === eng.name || x.id === eng.id || x.username === eng.username) : null) || {};
    const status = String(def.status || eng.status || '').trim().toLowerCase();
    const isResigned = status === 'resigned' || def.resigned === true || eng.resigned === true;
    if (!isResigned) return false;

    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
    const currentMonthKey = currentPeriodKey();
    const resDate = def.resignation_date || def.resigned_date || def.resigned_month || eng.resignation_date || eng.resigned_date || eng.resigned_month;
    if (resDate) {
      const resMonthKey = String(resDate).substring(0, 7);
      return monthKey > resMonthKey;
    }
    return monthKey > currentMonthKey;
  }

  findLiveEngineerMatch(eng) {
    if (!eng || !this.state || !Array.isArray(this.state.engineersList) || this.state.engineersList.length === 0) {
      return null;
    }
    const engUname = String(eng.username || '').trim().toLowerCase();
    const engNameLower = String(eng.name || eng.full_name || '').trim().toLowerCase();
    return this.state.engineersList.find(x => {
      const xu = String(x.username || '').trim().toLowerCase();
      if (engUname && xu) return xu === engUname;
      if (!engUname && engNameLower) {
        const xn = String(x.name || '').trim().toLowerCase();
        const xf = String(x.full_name || '').trim().toLowerCase();
        if (xn === engNameLower || xf === engNameLower) return true;
        if (Array.isArray(x.previous_names) && x.previous_names.some(p => String(p || '').trim().toLowerCase() === engNameLower)) {
          return true;
        }
      }
      return false;
    }) || null;
  }

  openLinkLegacyRowModal(legacyName) {
    const cleanLegacy = String(legacyName || '').trim();
    if (!cleanLegacy) return;
    const existing = document.getElementById('linkLegacyRowModal');
    if (existing) existing.remove();

    const activeAccounts = (this.state.engineersList || [])
      .filter(e => e && e.username && !this.isLeadershipAccount(e))
      .sort((a, b) => String(a.name || a.username).localeCompare(String(b.name || b.username)));

    const optionsHtml = activeAccounts.map(e => {
      const u = String(e.username).trim().toLowerCase();
      const label = `${toProperCase(e.name || u)} (@${u})`;
      return `<option value="${u}">${label}</option>`;
    }).join('');

    const modal = document.createElement('div');
    modal.id = 'linkLegacyRowModal';
    modal.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h3 class="text-base font-bold text-slate-900">Link Legacy Roster Row</h3>
            <p class="text-xs text-slate-500 mt-1">
              Assign <span class="font-semibold text-amber-700">"${toProperCase(cleanLegacy)}"</span> to its live account across all stored months. Duplicate rows are merged keeping populated shifts, and the old name is remembered for future restores.
            </p>
          </div>
          <button id="btnCloseLinkLegacy" type="button" class="text-slate-400 hover:text-slate-700 text-lg leading-none px-1">&times;</button>
        </div>
        <div class="space-y-1.5">
          <label for="linkLegacyAccountSelect" class="block text-xs font-semibold text-slate-700">Target Account (@username)</label>
          <select id="linkLegacyAccountSelect" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500">
            <option value="">-- Select account --</option>
            ${optionsHtml}
          </select>
        </div>
        <p id="linkLegacyError" class="hidden text-xs text-rose-600 font-medium"></p>
        <div class="flex items-center justify-end gap-2 pt-2">
          <button id="btnCancelLinkLegacy" type="button" class="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
          <button id="btnSubmitLinkLegacy" type="button" class="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 flex items-center gap-1.5">
            <span>Link & Merge All Months</span>
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    modal.querySelector('#btnCloseLinkLegacy').addEventListener('click', closeModal);
    modal.querySelector('#btnCancelLinkLegacy').addEventListener('click', closeModal);
    modal.addEventListener('click', (ev) => { if (ev.target === modal) closeModal(); });

    const submitBtn = modal.querySelector('#btnSubmitLinkLegacy');
    const selectEl = modal.querySelector('#linkLegacyAccountSelect');
    const errEl = modal.querySelector('#linkLegacyError');

    submitBtn.addEventListener('click', async () => {
      const targetUsername = String(selectEl.value || '').trim().toLowerCase();
      if (!targetUsername) {
        errEl.textContent = 'Please select a target account.';
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      const origHtml = submitBtn.innerHTML;
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<i class="ph ph-spinner animate-spin"></i> <span>Linking...</span>`;

      try {
        const token = (typeof localStorage !== 'undefined' && (localStorage.getItem('rosterx_auth_token') || localStorage.getItem('rosterx_token'))) ||
          (window.authService && typeof window.authService.getToken === 'function' ? window.authService.getToken() : '');
        const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const apiBase = (this.atlasService && typeof this.atlasService.getApiBase === 'function')
          ? this.atlasService.getApiBase().replace(/\/+$/, '')
          : '/api';
        const res = await fetch(`${apiBase}/roster/link-legacy-row`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ legacy_name: cleanLegacy, username: targetUsername })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to link legacy row.');
        }

        // Refresh engineers directory & clear stale grid caches so all months reload cleanly
        try {
          if (typeof localStorage !== 'undefined') {
            Object.keys(localStorage).forEach(k => {
              if (k.startsWith(STORAGE_KEYS.GRID_ROSTER_PREFIX)) localStorage.removeItem(k);
            });
          }
        } catch (_) {}

        if (this.atlasService && typeof this.atlasService.getEngineers === 'function') {
          const freshEngs = await this.atlasService.getEngineers();
          if (Array.isArray(freshEngs) && freshEngs.length > 0) {
            this.state.engineersList = freshEngs;
            this.saveEngineersList();
          }
        }
        await this.loadGridRosterForPeriod(this.state.currentYear, this.state.currentMonth);
        this.renderRoster();
        this.renderDailyCoverage();
        this.runRuleAudit();
        if (typeof this.updatePeriodIndicator === 'function') this.updatePeriodIndicator();
        if (typeof this.showToast === 'function') {
          this.showToast(data.message || `Linked "${cleanLegacy}" to @${targetUsername}.`);
        }
        closeModal();
      } catch (err) {
        errEl.textContent = err.message || 'Request failed.';
        errEl.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    });
  }

  filterGridEngineersForPeriod(engineers, year, month) {
    if (!Array.isArray(engineers)) return [];
    return engineers.filter(eng => {
      if (!eng) return false;
      const matchedDef = this.findLiveEngineerMatch(eng);
      const def = matchedDef || {};

      // 1. Strict Exclusion: Admin and Manager accounts NEVER appear on the Roster Matrix
      if (this.isLeadershipAccount(def) || this.isLeadershipAccount(eng)) {
        return false;
      }

      // 2. Honor explicit include_in_roster === false
      const inc = def.include_in_roster !== undefined ? def.include_in_roster : eng.include_in_roster;
      if (inc === false) return false;

      // 3. Resigned engineers: Exclude starting from the month AFTER resignation
      if (this.isEngineerResignedForPeriod(def, year, month) || this.isEngineerResignedForPeriod(eng, year, month)) {
        return false;
      }

      // Sync canonical username, live display name, role, weekly offs, and display_order
      if (def.username) eng.username = String(def.username).trim().toLowerCase();
      if (def.name) eng.name = def.name;
      if (!eng.role && def.role) eng.role = def.role;
      if ((!eng.default_weekly_offs || eng.default_weekly_offs.length === 0) && def.default_weekly_offs) {
        eng.default_weekly_offs = def.default_weekly_offs;
      }
      if (eng.display_order === undefined && def.display_order !== undefined) {
        eng.display_order = def.display_order;
      }

      return true;
    });
  }



  getEngineerUsername(eng) {

    if (!eng) return '';

    // Priority 1: Domain ID / prefix from email (e.g. user@example.com -> user)

    if (eng.email && typeof eng.email === 'string' && eng.email.includes('@')) {

      const prefix = eng.email.split('@')[0].trim().toLowerCase();

      if (prefix) return prefix;

    }

    // Priority 2: Explicit assigned username

    if (eng.username && typeof eng.username === 'string' && eng.username.trim()) {

      return eng.username.trim().toLowerCase();

    }

    // Priority 3: AuthService generator

    if (typeof window !== 'undefined' && window.authService && typeof window.authService.generateUsername === 'function') {

      return window.authService.generateUsername(eng.name, eng.email);

    }

    // Priority 4: Display name fallback

    const clean = String(eng.name || '').trim().toLowerCase();

    const parts = clean.split(/[\s\W]+/).filter(Boolean);

    return parts[0] || clean || 'user';

  }



  ensureEngineerUsernames() {

    if (!Array.isArray(this.state.engineersList)) return;

    let modified = false;

    this.state.engineersList.forEach(eng => {

      const proper = this.getEngineerUsername(eng);

      if (eng.username !== proper) {

        eng.username = proper;

        modified = true;

      }

    });

    if (modified) {

      this.saveEngineersList();

      if (typeof window !== 'undefined' && window.authService && typeof window.authService.syncEngineersList === 'function') {

        window.authService.syncEngineersList(this.state.engineersList);

      }

    }

  }



  loadEngineersList() {
    let list = null;
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(STORAGE_KEYS.ENGINEERS_LIST);
      if (stored) {
        try { list = JSON.parse(stored); } catch (e) { console.error('Failed to parse stored engineers', e); }
      }
    }
    if (!list || !Array.isArray(list) || list.length === 0) {
      list = JSON.parse(JSON.stringify(DEFAULT_ENGINEERS));
    }
    const isMgmt = (d) => {
      const incFlag = d.include_in_roster !== undefined ? d.include_in_roster : d.includeInRoster;
      if (typeof incFlag === 'boolean') return !incFlag;
      const u = String(d.username || d.id || '').trim().toLowerCase();
      const n = String(d.name || '').trim().toLowerCase();
      const fn = String(d.full_name || '').trim().toLowerCase();
      const r = String(d.role || '').trim().toLowerCase();
      return u === 'admin' || u === 'manager' || u === 'sysadmin' || u === 'system_admin' || u === 'administrator' ||
             n === 'admin' || n === 'manager' || n.includes('system admin') || n.includes('administrator') ||
             fn.includes('system admin') || fn.includes('administrator') ||
             r === 'manager' || (r === 'admin' && (u === 'admin' || n.includes('system') || n.includes('admin')));
    };
    const cleaned = list.filter(e => !isMgmt(e));
    return this.sortEngineersByWeekOffs(cleaned);
  }

  saveEngineersList() {
    this.state.engineersList = this.sortEngineersByWeekOffs(this.state.engineersList);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.ENGINEERS_LIST, JSON.stringify(this.state.engineersList));
    }
  }

  async syncEngineersFromAtlas() {
    try {
      const docs = await this.atlasService.getEngineers();
      if (Array.isArray(docs)) {
        const mockUn = new Set(["alexr", "sarahc", "davids", "elenar", "samirp", "hannahk", "marcusv", "danielc", "rachelr", "robertk"]);
        const isMgmt = (d) => {
          const incFlag = d.include_in_roster !== undefined ? d.include_in_roster : d.includeInRoster;
          if (typeof incFlag === 'boolean') return !incFlag;
          const u = String(d.username || d.id || '').trim().toLowerCase();
          const n = String(d.name || '').trim().toLowerCase();
          const fn = String(d.full_name || '').trim().toLowerCase();
          const r = String(d.role || '').trim().toLowerCase();
          return u === 'admin' || u === 'manager' || u === 'sysadmin' || u === 'system_admin' || u === 'administrator' ||
                 n === 'admin' || n === 'manager' || n.includes('system admin') || n.includes('administrator') ||
                 fn.includes('system admin') || fn.includes('administrator') ||
                 r === 'manager' || (r === 'admin' && (u === 'admin' || n.includes('system') || n.includes('admin')));
        };
        const validDocs = docs.filter(d => !mockUn.has(String(d.username || '').toLowerCase()) && !isMgmt(d));
        this.state.engineersList = this.sortEngineersByWeekOffs(validDocs);
        this.saveEngineersList();
        if (typeof window !== 'undefined' && window.authService && typeof window.authService.syncEngineersList === 'function') {
          window.authService.syncEngineersList(this.state.engineersList);
        }
      }
    } catch (e) {
      console.warn('Failed to sync engineers from Atlas on init:', e);
    }
  }



  loadConstraints() {

    if (typeof localStorage !== 'undefined') {

      const stored = localStorage.getItem(STORAGE_KEYS.CONSTRAINTS);

      if (stored) {

        try { return { ...DEFAULT_CONSTRAINTS, ...JSON.parse(stored) }; } catch (e) { console.error('Failed to parse constraints', e); }

      }

    }

    return JSON.parse(JSON.stringify(DEFAULT_CONSTRAINTS));

  }



  saveConstraints() {

    if (typeof localStorage !== 'undefined') {

      localStorage.setItem(STORAGE_KEYS.CONSTRAINTS, JSON.stringify(this.state.constraints));

    }

  }



  loadManualSwaps() {

    if (typeof localStorage !== 'undefined') {

      const stored = localStorage.getItem(STORAGE_KEYS.MANUAL_SWAPS);

      if (stored) {

        try {

          const parsed = JSON.parse(stored);

          if (Array.isArray(parsed)) {

            return parsed.filter(s => s && s.id !== 'swap_01');

          }

        } catch (e) { console.error('Failed to parse manual swaps', e); }

      }

    }

    return [];

  }



  saveManualSwaps() {

    if (typeof localStorage !== 'undefined') {

      localStorage.setItem(STORAGE_KEYS.MANUAL_SWAPS, JSON.stringify(this.state.manualSwaps));

    }

  }



  loadAbsenceRequests() {

    if (typeof localStorage !== 'undefined') {

      const stored = localStorage.getItem(STORAGE_KEYS.ABSENCE_REQUESTS);

      if (stored) {

        try {

          const parsed = JSON.parse(stored);

          if (Array.isArray(parsed)) {

            return parsed.filter(a => a && a.id !== 'abs_01');

          }

        } catch (e) { console.error('Failed to parse absence requests', e); }

      }

    }

    return [];

  }



  saveAbsenceRequests() {

    if (typeof localStorage !== 'undefined') {

      localStorage.setItem(STORAGE_KEYS.ABSENCE_REQUESTS, JSON.stringify(this.state.absenceRequests));

    }

  }



  loadLockedCells() {

    if (typeof localStorage !== 'undefined') {

      const stored = localStorage.getItem(STORAGE_KEYS.LOCKED_CELLS);

      if (stored) {

        try {

          const parsed = JSON.parse(stored);

          if (parsed && typeof parsed === 'object') {

            return parsed;

          }

        } catch (e) { console.error('Failed to parse locked cells', e); }

      }

    }

    return {};

  }



  saveLockedCells() {

    if (typeof localStorage !== 'undefined') {

      localStorage.setItem(STORAGE_KEYS.LOCKED_CELLS, JSON.stringify(this.state.lockedCells));

    }

  }



  // --- Initializer ---

  async init() {
    themeController.init();
    initGlobalModalGuard();
    registerPwaServiceWorker();
    mountIosInstallBanner();
    this.cacheDomElements();
    this.bindEvents();
    this.setupAtlasSyncBadge();

    // 1. Instant Optimistic Render: Synchronize controls and render immediately so table is never blank
    const activePeriodKey = `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
    if (this.dom.monthSelect) {
      populatePeriodSelect(this.dom.monthSelect, { back: 3, forward: 12, selectedKey: activePeriodKey, style: 'select' });
      this.dom.monthSelect.value = activePeriodKey;
    }

    this.updateActiveRulesBanner();
    this.updateTeamBadge();

    // Read-only enforcement for Manager role
    const activeAuthUser = (window.authService && window.authService.getCurrentUser()) || null;
    if (activeAuthUser) {
      const topBarName = document.getElementById('adminUserName');
      if (topBarName) topBarName.textContent = activeAuthUser.name || activeAuthUser.username || 'Admin';
      const pillImg = document.getElementById('adminAvatarImg');
      const pillIcon = document.getElementById('adminAvatarIcon');
      if (activeAuthUser.profile_picture && pillImg && pillIcon) {
        pillImg.src = activeAuthUser.profile_picture;
        pillImg.classList.remove('hidden');
        pillIcon.classList.add('hidden');
      }
    }
    if (activeAuthUser && activeAuthUser.role === 'manager') {
      document.body.classList.add('manager-readonly');
      const writeButtonIds = [
        'btnSaveAtlasDirect', 'btnSaveDraftDirect', 'btnToolbarClearGrid',
        'btnOpenImportModal', 'btnOpenTeamModal', 
        'btnOpenConstraintsModal', 'btnOpenSwapsModal', 'btnOpenRecoveryModal',
        'btnQuickEditRules', 'btnTopAddEngineer', 'btnSidebarAddEngineer', 'btnSidebarEditRules'
      ];
      writeButtonIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      const topBar = document.getElementById('adminUserName');
      if (topBar && !document.getElementById('managerReadOnlyBadge')) {
        const badge = document.createElement('span');
        badge.id = 'managerReadOnlyBadge';
        badge.className = 'ml-2 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-300';
        badge.textContent = 'Operations Manager';
        topBar.parentElement.appendChild(badge);
      }
    }

    // Populate initial grid immediately so the table headers (dates 1..31) and engineer rows appear instantly
    if (!this.state.gridRoster || this.state.gridRoster.length === 0) {
      const active = (this.state.engineersList || []).filter(e => e.status !== 'Resigned' && e.role !== 'admin' && e.role !== 'manager');
      this.state.gridRoster = this.sortGridRosterByWeekOffs(
        active.map(eng => ({
          id: eng.id || `eng_${eng.name.toLowerCase().replace(/[\s\W]+/g, '')}`,
          name: eng.name,
          shifts: new Array(this.state.totalDays).fill(''),
          status: eng.status || 'Active',
          role: eng.role || 'engineer',
          default_weekly_offs: eng.default_weekly_offs || ['Saturday', 'Sunday']
        }))
      );
    }

    const hadCachedRoster = Array.isArray(this.state.gridRoster) && this.state.gridRoster.length > 0 &&
      this.state.gridRoster.some(e => Array.isArray(e.shifts) && e.shifts.some(s => String(s || '').trim() !== ''));
    this._isInitialSyncPending = !hadCachedRoster;
    this._isTeamSyncPending = !(Array.isArray(this.state.engineersList) && this.state.engineersList.length > 0);

    try {
      this.renderHeaders();
      if (this._isInitialSyncPending && this.dom.rosterTableBody) {
        setBusy(this.dom.rosterTableBody, true);
        this.dom.rosterTableBody.innerHTML = renderRosterMatrixSkeleton(7, this.state.totalDays);
      } else {
        this.renderRoster();
      }
      this.updateShiftFilterUI();
      if (!this._isInitialSyncPending) {
        this.runRuleAudit();
      } else {
        const dashAudit = document.getElementById('dashRuleAuditContainer');
        if (dashAudit) {
          setBusy(dashAudit, true);
          dashAudit.innerHTML = renderRuleAuditSkeleton();
        }
      }
    } catch (renderErr) {
      console.error('Initial optimistic render failed (continuing startup sync):', renderErr);
    }

    // 2. Perform live synchronization with MongoDB Atlas in background
    (async () => {
      try {
        await this.syncEngineersFromAtlas();
        this._isTeamSyncPending = false;
        this.ensureEngineerUsernames();
        await this.syncConstraintsFromAtlas();
        await this.loadGridRosterForPeriod(this.state.currentYear, this.state.currentMonth);
        this._isInitialSyncPending = false;

        this.updateActiveRulesBanner();
        this.updateTeamBadge();
        this.renderHeaders();
        this.renderRoster();
        this.updateShiftFilterUI();
        this.runRuleAudit();
        this.refreshDashboardTelemetry();
        this.refreshSwapCarryCache().catch(() => {});
        if (this.activeTab === 'team') {
          this.renderTeamTab();
        }
      } catch (err) {
        this._isTeamSyncPending = false;
        this._isInitialSyncPending = false;
        console.warn('Atlas background sync error:', err);
        this.renderRoster();
        this.runRuleAudit();
        if (this.activeTab === 'team') {
          this.renderTeamTab();
        }
      }
    })();

    // 3. Tab Architecture Initialization
    this.bindTabEvents();
    this.refreshDashboardTelemetry();

    // Initialize Conversational AI Assistant
    if (this.aiAssistant) {
      this.aiAssistant.init();
    }

    // Initialize Shift Roster Generator
    if (this.shiftGenerator) {
      this.shiftGenerator.init();
    }

    // Initialize Broadcast Console Controller
    broadcastController.init({
      atlasService: this.atlasService,
      getEngineers: () => this.state.engineersList || [],
      showToast: (msg, type) => this.showToast(msg, type)
    });

    // 4. Adaptive Mobile Portrait Bottom Dock + Mobile Landscape Left Rail (5 Android Admin Tabs)
    this.activeAdminHub = 'overview';
    this.mobileNavShell = new MobileNavShell({
      tabs: [
        { id: 'dashboard', label: 'Dashboard', icon: 'ph-gauge' },
        { id: 'team', label: 'Register', icon: 'ph-users-three' },
        { id: 'matrix', label: 'Rosters', icon: 'ph-table' },
        { id: 'broadcast', label: 'Broadcast', icon: 'ph-megaphone' },
        { id: 'diagnostics', label: 'More', icon: 'ph-dots-three-circle' }
      ],
      rosterTabId: 'matrix',
      onTabSelected: (tabId) => this.switchTab(tabId)
    });
    this.mobileNavShell.mount();
    this.mobileNavShell.setActive(this.activeTab);

    // 4.1 Horizontal Swipe Tab Switching with Rubber-Band Spring Recoil
    this.swipeController = new SwipeTabController({
      container: document.getElementById('printArea'),
      getTabs: () => this.mobileNavShell.tabs,
      getActiveTab: () => this.activeTab,
      onSwitchTab: (tabId) => this.switchTab(tabId),
      onDragProgress: (fractional, boundaryOffset, isSpring) => {
        this.mobileNavShell.setDragProgress(fractional, boundaryOffset, isSpring);
      },
      rosterTabId: 'matrix',
      isSuspended: () => Boolean(document.documentElement.dataset.modalGuardActive === 'true' || document.querySelector('.rx-modal-backdrop, #geminiSettingsModal:not(.hidden), #accountModal:not(.hidden), #quickEditModal:not(.hidden)'))
    });
    this.swipeController.mount();

    // 5. Leave Approvals, Server Credential Tracker & 6-Palette Appearance inside Admin More Hub
    const leaveHost = document.getElementById('adminLeaveApprovalsHost');
    if (leaveHost) {
      this.leaveApprovalsController = new LeaveApprovalsController({
        container: leaveHost,
        currentUser: activeAuthUser || { role: 'admin', name: 'Admin' },
        onToast: (msg, type) => this.showToast(msg, type),
        onRosterMutated: () => this.renderRoster()
      });
    }

    const credHost = document.getElementById('adminCredentialTrackerHost');
    if (credHost) {
      this.credentialTracker = new CredentialTrackerController({
        container: credHost,
        currentUser: activeAuthUser || { role: 'admin', name: 'Admin' },
        onToast: (msg, type) => this.showToast(msg, type)
      });
    }
    this.mountAdminAppearancePicker();
    this.bindAdminHubSwitcher();

    const usersHost = document.getElementById('rxUsersPanelHost');
    if (usersHost) {
      this.usersPanel = new UsersPanelController({
        container: usersHost,
        onToast: (msg, type) => this.showToast(msg, type),
        onFetchUserHistory: (username) => this.atlasService.getUserHistory(username),
        onEmailUsers: (users, opts) => {
          this.switchTab('broadcast');
          setTimeout(() => {
            broadcastController.prefillEmailRecipients(users, opts);
            this.showToast(`Pre-filled ${users.length} email recipient${users.length === 1 ? '' : 's'} in Broadcast Console.`);
          }, 80);
        }
      });
      this.usersPanel.mount();
    }

    // 6. Deep-link routing parity (/open/roster, /open/notifications, /open/credentials, /open/profile)
    const deepLink = consumeDeepLinkHash();
    if (deepLink === 'roster') {
      this.switchTab('matrix');
    } else if (deepLink === 'notifications') {
      this.switchTab('broadcast');
    } else if (deepLink === 'credentials') {
      this.switchTab('diagnostics');
      this.switchAdminHub('credentials');
    } else if (deepLink === 'leave_approvals') {
      this.switchTab('diagnostics');
      this.switchAdminHub('leave_approvals');
    } else if (deepLink === 'profile') {
      document.getElementById('adminUserPill')?.click();
    }
  }

  mountAdminAppearancePicker() {
    const host = document.getElementById('adminAppearanceHost');
    if (!host) return;
    host.innerHTML = themeController.renderAppearancePickerHtml();
    themeController.bindAppearancePicker(host);
  }

  bindAdminHubSwitcher() {
    document.querySelectorAll('.admin-hub-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = btn.dataset.adminHub;
        if (sub) this.switchAdminHub(sub);
      });
    });

    document.querySelectorAll('[data-admin-hub-card]').forEach((card) => {
      card.addEventListener('click', () => {
        const sub = card.dataset.adminHubCard;
        if (sub) this.switchAdminHub(sub);
      });
    });

    document.querySelectorAll('.btnBackToAdminHub').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.switchAdminHub('overview');
      });
    });
  }

  async switchAdminHub(sub) {
    this.activeAdminHub = sub || 'overview';
    const subTarget = this.activeAdminHub;
    ['overview', 'leave_approvals', 'credentials', 'diagnostics', 'appearance'].forEach((id) => {
      const panel = document.getElementById(`adminHubPanel_${id}`);
      if (panel) panel.classList.toggle('hidden', id !== subTarget);
    });
    document.querySelectorAll('.admin-hub-btn').forEach((btn) => {
      const active = btn.dataset.adminHub === subTarget;
      btn.className = active
        ? 'admin-hub-btn px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer bg-indigo-600 text-white shadow-sm flex items-center gap-1.5'
        : 'admin-hub-btn px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 flex items-center gap-1.5';
    });

    if (subTarget === 'overview') {
      this.stopDiagnosticsLivePolling();
      this.refreshAdminHubOverviewBadges();
    } else if (subTarget === 'leave_approvals') {
      this.stopDiagnosticsLivePolling();
      this.leaveApprovalsController?.load();
    } else if (subTarget === 'credentials') {
      this.stopDiagnosticsLivePolling();
      this.credentialTracker?.load();
    } else if (subTarget === 'diagnostics') {
      this.refreshDiagnosticsPanel();
      if (!this.diagnosticsLogsCollapsed) {
        this.startDiagnosticsLivePolling();
      }
    } else if (subTarget === 'appearance') {
      this.stopDiagnosticsLivePolling();
      this.mountAdminAppearancePicker();
    }
  }

  async refreshAdminHubOverviewBadges() {
    // 1. Leave approvals queue count badge
    try {
      const res = await fetch('/api/leave/admin-queue', { headers: getAuthHeaders() });
      const data = await res.json();
      const badgeEl = document.getElementById('adminHubBadge_leave');
      if (badgeEl && data.success) {
        const pendingCount = (data.pending_requests || []).length;
        badgeEl.innerHTML = pendingCount > 0
          ? `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">${pendingCount} Pending Approvals</span>`
          : `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">Queue Clear</span>`;
      }
    } catch (_) {}

    // 2. Server credentials badge
    try {
      const res = await fetch('/api/credentials', { headers: getAuthHeaders() });
      const data = await res.json();
      const badgeEl = document.getElementById('adminHubBadge_credentials');
      if (badgeEl && data.success) {
        const items = data.data || [];
        const expired = items.filter(t => String(t.status || '').toUpperCase() === 'EXPIRED').length;
        const expiring = items.filter(t => ['EXPIRING_SOON', 'EXPIRES_TODAY'].includes(String(t.status || '').toUpperCase())).length;
        if (expired > 0) {
          badgeEl.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">${expired} Expired</span>`;
        } else if (expiring > 0) {
          badgeEl.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">${expiring} Expiring Soon</span>`;
        } else {
          badgeEl.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">${items.length > 0 ? `${items.length} Active Trackers` : 'All Healthy'}</span>`;
        }
      }
    } catch (_) {}

    // 3. Diagnostics badge
    const diagBadge = document.getElementById('adminHubBadge_diagnostics');
    if (diagBadge) {
      diagBadge.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">Diagnostics &amp; Logs</span>`;
    }

    // 4. Appearance badge
    const appBadge = document.getElementById('adminHubBadge_appearance');
    if (appBadge) {
      const p = themeController.getActivePalette();
      appBadge.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">${escapeHtml(p?.name || 'Themes & Palettes')}</span>`;
    }
  }

  // --- Dynamic Tab Architecture & Telemetry Controller ---

  bindTabEvents() {
    // Desktop Nav Tab buttons
    document.querySelectorAll('.nav-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        if (tab) this.switchTab(tab);
      });
    });

    // Mobile Dock buttons
    document.querySelectorAll('.mobile-dock-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        if (tab) this.switchTab(tab);
      });
    });

    // Quick Trigger buttons on Dashboard
    document.getElementById('btnDashJumpToMatrix')?.addEventListener('click', () => {
      this.switchTab('matrix');
    });

    document.getElementById('btnDashTriggerAudit')?.addEventListener('click', () => {
      this.switchTab('matrix');
      this.runRuleAudit();
      this.openAuditDetailsModal();
    });

    document.getElementById('btnHeaderRefreshTelemetry')?.addEventListener('click', () => {
      this.refreshDashboardTelemetry();
      this.showToast('Live telemetry refreshed from MongoDB Atlas & host runtime.');
    });

    // Desktop Theme Cycle Toggle
    document.getElementById('btnThemeToggle')?.addEventListener('click', () => {
      themeController.cycleTheme();
    });

    // Collapsible Desktop Sidebar (248px <-> 72px rail, persisted in localStorage)
    const sidebarEl = document.getElementById('rxDesktopSidebar');
    const toggleBtn = document.getElementById('btnToggleSidebar');
    const syncSidebarToggleA11y = () => {
      if (!toggleBtn || !sidebarEl) return;
      const isTablet = window.innerWidth >= 768 && window.innerWidth < 1024;
      const isCollapsed = isTablet
        ? !sidebarEl.classList.contains('is-tablet-expanded')
        : document.documentElement.classList.contains('rx-sidebar-collapsed');
      toggleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      toggleBtn.setAttribute('aria-label', isCollapsed ? 'Expand sidebar' : 'Collapse sidebar');
      toggleBtn.title = isCollapsed ? 'Expand sidebar' : 'Collapse sidebar';
    };
    syncSidebarToggleA11y();
    toggleBtn?.addEventListener('click', () => {
      if (!sidebarEl) return;
      const isTablet = window.innerWidth >= 768 && window.innerWidth < 1024;
      if (isTablet) {
        sidebarEl.classList.toggle('is-tablet-expanded');
      } else {
        const collapsed = document.documentElement.classList.toggle('rx-sidebar-collapsed');
        try {
          localStorage.setItem('rosterx_sidebar_collapsed', collapsed ? '1' : '0');
        } catch (_) {}
      }
      syncSidebarToggleA11y();
    });
    window.addEventListener('resize', syncSidebarToggleA11y);

    // Sidebar OPERATIONS & Topbar Quick Actions
    const openAddEng = () => this.openEngineerForm(null);
    const runAuditAction = () => {
      this.runRuleAudit();
      this.openAuditDetailsModal();
    };
    const refreshLiveAction = () => {
      this.refreshDashboardTelemetry();
      this.showToast('Live telemetry refreshed from MongoDB Atlas & host runtime.');
    };

    document.getElementById('btnTopAddEngineer')?.addEventListener('click', openAddEng);
    document.getElementById('btnSidebarAddEngineer')?.addEventListener('click', openAddEng);
    document.getElementById('btnSidebarServerMgmt')?.addEventListener('click', () => {
      this.switchTab('diagnostics');
      this.switchAdminHub('diagnostics');
    });
    document.getElementById('btnSidebarLeaveApprovals')?.addEventListener('click', () => {
      this.switchTab('diagnostics');
      this.switchAdminHub('leave_approvals');
    });
    document.getElementById('btnSidebarCredentials')?.addEventListener('click', () => {
      this.switchTab('diagnostics');
      this.switchAdminHub('credentials');
    });
    document.getElementById('btnMoreHubOpenUsers')?.addEventListener('click', () => this.switchTab('users'));
    document.getElementById('btnDashAuditCard')?.addEventListener('click', runAuditAction);
    document.getElementById('btnSidebarExportRoster')?.addEventListener('click', () => this.openExportModal());
    document.getElementById('btnDashExportCard')?.addEventListener('click', () => this.openExportModal());
    document.getElementById('btnDashRecoveryCard')?.addEventListener('click', () => this.openRecoveryModal());
    document.getElementById('btnDashBroadcastCard')?.addEventListener('click', () => this.switchTab('broadcast'));
    document.getElementById('btnDashMobileMatrix')?.addEventListener('click', () => this.switchTab('matrix'));
    document.getElementById('btnSidebarRefreshData')?.addEventListener('click', refreshLiveAction);
    document.getElementById('btnSidebarVerifyStatus')?.addEventListener('click', refreshLiveAction);

    // KPI Card Deep-Jump Navigation
    document.getElementById('kpiCardEngineers')?.addEventListener('click', () => this.switchTab('team'));
    document.getElementById('kpiCardOnDuty')?.addEventListener('click', () => {
      document.getElementById('radarMorningEngineers')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    document.getElementById('kpiCardCompliance')?.addEventListener('click', () => {
      this.runRuleAudit();
      this.openAuditDetailsModal();
    });
    document.getElementById('kpiCardViolations')?.addEventListener('click', () => {
      this.runRuleAudit();
      this.openAuditDetailsModal();
    });
    document.getElementById('kpiCardNightLoad')?.addEventListener('click', () => this.switchTab('matrix'));

    // Segmented Daily Coverage Trend Range Toggle (7d | 14d | Month)
    this._dashTrendRange = this._dashTrendRange || 'month';
    document.querySelectorAll('[data-trend-range]').forEach(btn => {
      btn.addEventListener('click', () => {
        const range = btn.getAttribute('data-trend-range');
        if (!range) return;
        this._dashTrendRange = range;
        document.querySelectorAll('[data-trend-range]').forEach(b => {
          const active = b.getAttribute('data-trend-range') === range;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        this.refreshDashboardAnalytics();
      });
    });

    // Global Options Command Search (replaces old engineer filter on topbar & mobile search bars)
    this._dashSearchQuery = '';
    const desktopSearchWrap = document.getElementById('dashSearchWrap');
    const mobileSearchWrap = document.getElementById('dashSearchWrapMobile');
    const desktopSearch = document.getElementById('dashSearchInput');
    const mobileSearch = document.getElementById('dashSearchInputMobile');
    const desktopClear = document.getElementById('btnDashSearchClear');
    const mobileClear = document.getElementById('btnDashSearchClearMobile');
    const desktopKbd = document.getElementById('dashSearchKbd');

    this.commandSearch = new CommandSearchController({
      bindings: [
        { wrap: desktopSearchWrap, input: desktopSearch, clearBtn: desktopClear, kbdHint: desktopKbd },
        { wrap: mobileSearchWrap, input: mobileSearch, clearBtn: mobileClear }
      ],
      commands: [
        // Pages
        {
          id: 'page-dashboard',
          category: 'Pages',
          label: 'Dashboard',
          description: 'Live NOC telemetry, KPIs & coverage trend chart',
          icon: 'ph-gauge',
          keywords: ['home', 'overview', 'kpi', 'telemetry', 'coverage', 'radar', 'audit'],
          run: () => this.switchTab('dashboard')
        },
        {
          id: 'page-users',
          category: 'Pages',
          label: 'Users',
          description: 'Grouped accounts, devices, app versions & history',
          icon: 'ph-identification-card',
          keywords: ['devices', 'versions', 'history', 'login', 'platform', 'android', 'ios', 'pwa'],
          run: () => this.switchTab('users')
        },
        {
          id: 'page-team',
          category: 'Pages',
          label: 'Register & Team',
          description: 'Engineer directory, roles, status & weekly offs',
          icon: 'ph-users-three',
          keywords: ['engineers', 'directory', 'staff', 'members', 'weekly off', 'roles'],
          run: () => this.switchTab('team')
        },
        {
          id: 'page-matrix',
          category: 'Pages',
          label: 'Roster Matrix',
          description: 'Interactive monthly shift scheduling grid',
          icon: 'ph-table',
          keywords: ['schedule', 'shifts', 'grid', 'calendar', 'month', 'ns', 'fs', 'ss'],
          run: () => this.switchTab('matrix')
        },
        {
          id: 'page-broadcast',
          category: 'Pages',
          label: 'Broadcast Console',
          description: 'Send In-App, FCM Push & Email notifications',
          icon: 'ph-megaphone',
          keywords: ['notifications', 'email', 'push', 'fcm', 'announcement', 'message'],
          run: () => this.switchTab('broadcast')
        },
        {
          id: 'page-more',
          category: 'Pages',
          label: 'More Hub & Diagnostics',
          description: 'Hub overview, leave approvals, credentials & logs',
          icon: 'ph-dots-three-circle',
          keywords: ['hub', 'diagnostics', 'settings', 'more', 'system'],
          run: () => {
            this.switchTab('diagnostics');
            this.switchAdminHub('overview');
          }
        },
        // Operations
        {
          id: 'op-add-engineer',
          category: 'Operations',
          label: 'Add Engineer',
          description: 'Register a new team member into RosterX',
          icon: 'ph-user-plus',
          keywords: ['new', 'create', 'member', 'register', 'onboard'],
          run: () => this.openEngineerForm(null)
        },
        {
          id: 'op-export-roster',
          category: 'Operations',
          label: 'Export Roster',
          description: 'Download Excel (.xlsx) or roster report',
          icon: 'ph-file-xls',
          keywords: ['download', 'excel', 'xlsx', 'csv', 'report'],
          run: () => this.openExportModal()
        },
        {
          id: 'op-refresh-live',
          category: 'Operations',
          label: 'Refresh Live Data',
          description: 'Reload backend telemetry & coverage radar',
          icon: 'ph-arrows-clockwise',
          keywords: ['sync', 'reload', 'update', 'atlas', 'pulse'],
          run: () => {
            this.refreshDashboardTelemetry();
            this.showToast('Refreshing live telemetry…', 'info');
          }
        },
        {
          id: 'op-run-audit',
          category: 'Operations',
          label: 'Run Audit',
          description: 'Inspect roster rule compliance & fatigue checks',
          icon: 'ph-shield-check',
          keywords: ['rules', 'violations', 'compliance', 'check', 'fatigue', 'verify'],
          run: () => document.getElementById('btnDashTriggerAudit')?.click()
        },
        {
          id: 'op-verify-server',
          category: 'Operations',
          label: 'Verify Server Status',
          description: 'Check Render API connectivity & Atlas ping',
          icon: 'ph-cloud-check',
          keywords: ['health', 'ping', 'online', 'status', 'atlas', 'connection'],
          run: () => document.getElementById('btnSidebarVerifyStatus')?.click()
        },
        {
          id: 'op-toggle-theme',
          category: 'Operations',
          label: 'Toggle Theme',
          description: 'Cycle System / Light / Dark appearance mode',
          icon: 'ph-moon-stars',
          keywords: ['dark', 'light', 'system', 'mode', 'color'],
          run: () => document.getElementById('btnThemeToggle')?.click()
        },
        // Tools & Settings
        {
          id: 'tool-server-mgmt',
          category: 'Tools & Settings',
          label: 'Server Management',
          description: 'Runtime telemetry, memory & live server logs',
          icon: 'ph-terminal-window',
          keywords: ['logs', 'terminal', 'backend', 'diagnostics', 'uptime', 'memory'],
          run: () => {
            this.switchTab('diagnostics');
            this.switchAdminHub('diagnostics');
          }
        },
        {
          id: 'tool-leave-approvals',
          category: 'Tools & Settings',
          label: 'Leave Approvals',
          description: 'Review pending leave requests & annual quota',
          icon: 'ph-check-square-offset',
          keywords: ['leave', 'requests', 'approve', 'holiday', 'quota', 'queue'],
          run: () => {
            this.switchTab('diagnostics');
            this.switchAdminHub('leave_approvals');
          }
        },
        {
          id: 'tool-credentials',
          category: 'Tools & Settings',
          label: 'Credential Tracker',
          description: 'Track server credentials & rotation logs',
          icon: 'ph-key',
          keywords: ['password', 'keys', 'rotation', 'vault', 'access', 'secrets'],
          run: () => {
            this.switchTab('diagnostics');
            this.switchAdminHub('credentials');
          }
        },
        {
          id: 'tool-roster-rules',
          category: 'Tools & Settings',
          label: 'Roster Rules',
          description: 'Edit night caps, shift minimums & rest hours',
          icon: 'ph-sliders-horizontal',
          keywords: ['constraints', 'night', 'rest', 'fs', 'ss', 'swap-first', 'settings'],
          run: () => this.openConstraintsModal()
        },
        {
          id: 'tool-ai-studio',
          category: 'Tools & Settings',
          label: 'AI Studio',
          description: 'Open AI roster assistant & smart scheduling',
          icon: 'ph-sparkle',
          keywords: ['gemini', 'assistant', 'generate', 'auto', 'smart'],
          run: () => this.openAiModal()
        },
        {
          id: 'tool-appearance',
          category: 'Tools & Settings',
          label: 'Appearance & Palettes',
          description: 'Choose accent color palette & theme mode',
          icon: 'ph-palette',
          keywords: ['palette', 'accent', 'color', 'theme', 'dark', 'light'],
          run: () => {
            this.switchTab('diagnostics');
            this.switchAdminHub('overview');
            setTimeout(() => {
              document.getElementById('adminAppearanceHost')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 120);
          }
        }
      ]
    });

    document.getElementById('btnOpenTeamModalFromTab')?.addEventListener('click', () => {
      this.openEngineerForm(null);
    });

    document.getElementById('btnOpenSwapsModalFromTab')?.addEventListener('click', () => {
      this.openSwapsModal();
    });

    document.getElementById('btnOpenAiModalFromTab')?.addEventListener('click', () => {
      this.openAiModal();
    });

    document.getElementById('btnDiagRefreshLogs')?.addEventListener('click', () => {
      this.loadDiagnosticsTerminal();
    });

    document.getElementById('btnDiagClearLogs')?.addEventListener('click', async () => {
      await this.atlasService.clearServerLogs();
      this.loadDiagnosticsTerminal();
      this.showToast('Server log buffer cleared.');
    });

    document.getElementById('btnToggleTerminalLogs')?.addEventListener('click', () => {
      this.toggleDiagnosticsTerminal();
    });

    document.getElementById('btnDiagRefreshAll')?.addEventListener('click', async () => {
      await this.refreshDiagnosticsPanel();
      this.showToast('Diagnostics & storage metrics updated.');
    });
  }

  switchTab(tabId) {
    this.activeTab = tabId;

    const tabTitleMap = {
      dashboard: 'Dashboard',
      users: 'Users',
      team: 'Register & Team',
      matrix: 'Roster Matrix',
      broadcast: 'Broadcast Console',
      diagnostics: 'More Hub & Diagnostics'
    };
    const tabSubtitleMap = {
      dashboard: 'RosterX NOC Telemetry & Shift Coverage',
      users: 'Contacts, devices, platforms & app versions',
      team: 'Engineer directory, roles & weekly-off lifecycle',
      matrix: 'Interactive monthly shift scheduling grid',
      broadcast: 'Multi-channel In-App, FCM Push & Email dispatch',
      diagnostics: 'Leave approvals, credentials, runtime logs & appearance'
    };
    const activeTitle = tabTitleMap[tabId] || 'Operations Console';
    document.title = `RosterX — ${activeTitle}`;

    const topTitleEl = document.getElementById('topbarPageTitle');
    const topSubEl = document.getElementById('topbarPageSubtitle');
    if (topTitleEl) {
      topTitleEl.textContent = activeTitle;
      topTitleEl.classList.remove('rx-heading-enter');
      void topTitleEl.offsetWidth;
      topTitleEl.classList.add('rx-heading-enter');
    }
    if (topSubEl) {
      topSubEl.textContent = tabSubtitleMap[tabId] || 'RosterX Operations Console';
    }

    // Toggle panels with crisp ~200ms fade+lift entrance (reduced-motion safe via CSS)
    document.querySelectorAll('.tab-panel').forEach(p => {
      if (p.id === `tabContent_${tabId}`) {
        p.classList.remove('hidden', 'rx-tab-enter');
        void p.offsetWidth;
        p.classList.add('rx-tab-enter');
      } else {
        p.classList.add('hidden');
        p.classList.remove('rx-tab-enter');
      }
    });

    // Update Desktop Sidebar Navigation Tabs (.is-active + aria-current)
    document.querySelectorAll('.nav-tab-btn').forEach(btn => {
      const btnTab = btn.dataset.tab;
      const isTarget = btnTab === tabId;
      btn.classList.toggle('is-active', isTarget);
      if (isTarget) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    // Sync adaptive Mobile Bottom Dock & Landscape Left Rail
    if (this.mobileNavShell) {
      this.mobileNavShell.setActive(tabId);
    }

    // Stop diagnostics live polling if leaving diagnostics tab
    if (tabId !== 'diagnostics') {
      this.stopDiagnosticsLivePolling();
    }

    // Contextual refresh based on tab
    if (tabId === 'dashboard') {
      this.refreshDashboardTelemetry();
    } else if (tabId === 'users') {
      this.refreshDashboardTelemetry();
    } else if (tabId === 'matrix') {
      this.renderHeaders();
      this.renderRoster();
    } else if (tabId === 'team') {
      this.renderTeamTab();
    } else if (tabId === 'diagnostics') {
      this.switchAdminHub(this.activeAdminHub || 'overview');
      if (this.activeAdminHub === 'diagnostics') {
        this.refreshDiagnosticsPanel();
        if (!this.diagnosticsLogsCollapsed) {
          this.startDiagnosticsLivePolling();
        }
      }
    } else if (tabId === 'broadcast') {
      broadcastController.renderRecipientChips();
      broadcastController.populatePreviewEngineers();
      broadcastController.updatePreview();
      broadcastController.loadHistory();
    }
  }

  async refreshDashboardTelemetry() {
    const telGrid = document.getElementById('diagnosticsTelemetryGrid');
    const auditBox = document.getElementById('dashboardAuditStreamContainer');
    const dashSkHost = document.getElementById('rxDashSkeletonHost');
    const dashContent = document.getElementById('rxDashContentWrap');
    const showFullDashSkeleton = !this._hasDashboardLoaded && dashSkHost && dashContent;

    if (showFullDashSkeleton) {
      dashSkHost.innerHTML = renderDashboardFullSkeleton();
      dashSkHost.classList.remove('hidden');
      dashContent.classList.add('hidden');
      setBusy(dashSkHost, true);
      announceLoading('rxDashLoadingStatus', 'Loading dashboard telemetry');
    }
    if (this.usersPanel && !this._hasTelemetryLoaded) {
      this.usersPanel.setLoading(true);
    }
    if (telGrid && !this._hasTelemetryLoaded) setBusy(telGrid, true);
    if (auditBox && !this._hasAuditStreamLoaded) {
      setBusy(auditBox, true);
      auditBox.innerHTML = renderAuditStreamSkeleton(4);
      announceLoading('auditStreamLoadingStatus', 'Loading operational audit stream');
    }

    try {
      const [serverTel, userTel] = await Promise.all([
        this.atlasService.getServerTelemetry(),
        this.atlasService.getUserTelemetry()
      ]);

      if (serverTel) {
        const uptimeEl = document.getElementById('telemetryUptime');
        if (uptimeEl) uptimeEl.textContent = serverTel.uptime_formatted || `${serverTel.uptime_seconds}s`;

        const envEl = document.getElementById('telemetryEnv');
        if (envEl && serverTel.environment) {
          envEl.textContent = `Python ${serverTel.environment.python_version} • ${serverTel.environment.os_platform}`;
        }

        const pingEl = document.getElementById('telemetryPing');
        if (pingEl && serverTel.atlas) {
          pingEl.textContent = `${serverTel.atlas.ping_ms} ms`;
        }

        const atlasStatusEl = document.getElementById('telemetryAtlasStatus');
        if (atlasStatusEl && serverTel.atlas) {
          const isOnline = serverTel.atlas.status.includes('CONNECTED');
          atlasStatusEl.textContent = isOnline ? 'ONLINE' : 'OFFLINE';
          atlasStatusEl.className = isOnline
            ? 'text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase'
            : 'text-[9px] font-bold text-rose-600 dark:text-rose-400 uppercase';
        }

        // Sync pinned sidebar Live Status Card (Hybrid Dashboard shell)
        const sbBadge = document.getElementById('telemetryStatusBadge');
        const sbDot = document.getElementById('sidebarStatusDot');
        const sbTitle = document.getElementById('sidebarStatusTitle');
        const sbPing = document.getElementById('sidebarStatusPing');
        const sbSync = document.getElementById('sidebarStatusSync');
        const isOnline = Boolean(serverTel.atlas && String(serverTel.atlas.status || '').includes('CONNECTED'));
        if (sbBadge) sbBadge.textContent = isOnline ? 'ONLINE' : 'DEGRADED';
        if (sbDot) {
          sbDot.style.background = isOnline ? '#6ee7b7' : '#fda4af';
          sbDot.classList.toggle('is-live', isOnline);
        }
        if (sbTitle) sbTitle.textContent = isOnline ? 'Atlas & API Connected' : 'Atlas Check Needed';
        if (sbPing && serverTel.atlas) {
          sbPing.textContent = `Atlas Ping: ${serverTel.atlas.ping_ms} ms · ${serverTel.memory_rss_mb ? `${serverTel.memory_rss_mb} MB` : 'Live'}`;
        }
        if (sbSync) {
          const istTime = getIstNow().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
          sbSync.textContent = `Sync: ${istTime} IST`;
        }

        const collEl = document.getElementById('telemetryCollections');
        if (collEl && serverTel.atlas && serverTel.atlas.collections) {
          const c = serverTel.atlas.collections;
          collEl.textContent = `Eng: ${c.engineers || 0} • Rosters: ${c.rosters || 0}`;
        }

        const memEl = document.getElementById('telemetryMemory');
        if (memEl) {
          memEl.textContent = serverTel.memory_rss_mb ? `${serverTel.memory_rss_mb} MB` : 'Dynamic RSS';
        }

        const netEl = document.getElementById('telemetryNetwork');
        if (netEl && serverTel.network) {
          const isRend = serverTel.environment?.is_render ? 'Render Cloud' : 'Host LAN';
          netEl.textContent = `Port ${serverTel.network.port} • ${isRend}`;
        }

        this.renderDiagnosticsBuildAndDbStats(serverTel);
      }

      if (userTel) {
        const totalUsersEl = document.getElementById('telemetryTotalUsers');
        if (totalUsersEl) {
          totalUsersEl.textContent = `${userTel.total_engineers} Engineers`;
        }

        const platEl = document.getElementById('telemetryPlatforms');
        if (platEl && userTel.platform_breakdown) {
          platEl.textContent = `Web: ${userTel.platform_breakdown['Web Portal'] || 0} • App: ${userTel.platform_breakdown['Android App'] || 0}`;
        }

        const act24El = document.getElementById('telemetryActive24h');
        if (act24El && userTel.active_windows) {
          act24El.textContent = `${userTel.active_windows.last_24h || 0} Active (24h)`;
        }

        const winEl = document.getElementById('telemetryActiveWindows');
        if (winEl && userTel.active_windows) {
          winEl.textContent = `1h: ${userTel.active_windows.last_1h || 0} • 7d: ${userTel.active_windows.last_7d || 0}`;
        }

        this._hasAuditStreamLoaded = true;
        this.renderAuditStream(userTel.recent_audit_log || []);

        if (this.usersPanel) {
          this.usersPanel.setData({
            usersDevices: userTel.users_devices || [],
            latestVersion: userTel.latest_version || ''
          });
        }
      }

      if (serverTel || userTel) {
        this._hasTelemetryLoaded = true;
        if (telGrid) {
          setBusy(telGrid, false);
          triggerReveal(telGrid);
        }
      }
      if (!userTel && this.usersPanel && !this.usersPanel._hasLoaded) {
        this.usersPanel.setData({ usersDevices: [], latestVersion: '' });
      }

      if (showFullDashSkeleton) {
        this._hasDashboardLoaded = true;
        dashSkHost.classList.add('hidden');
        dashSkHost.innerHTML = '';
        setBusy(dashSkHost, false);
        dashContent.classList.remove('hidden');
        triggerReveal(dashContent);
        announceLoading('rxDashLoadingStatus', 'Dashboard telemetry loaded');
      }

      await this.renderTodayNocCoverageRadar();
      this.refreshDashboardAnalytics();
    } catch (e) {
      console.warn('Failed to refresh dashboard telemetry:', e);
      if (telGrid) setBusy(telGrid, false);
      if (showFullDashSkeleton) {
        this._hasDashboardLoaded = true;
        dashSkHost.classList.add('hidden');
        dashSkHost.innerHTML = '';
        setBusy(dashSkHost, false);
        dashContent.classList.remove('hidden');
        announceLoading('rxDashLoadingStatus', 'Dashboard telemetry unavailable');
      }
      if (this.usersPanel && !this.usersPanel._hasLoaded) {
        this.usersPanel.setData({ usersDevices: [], latestVersion: '' });
      }
      const sbBadge = document.getElementById('telemetryStatusBadge');
      const sbTitle = document.getElementById('sidebarStatusTitle');
      const sbPing = document.getElementById('sidebarStatusPing');
      if (sbBadge) sbBadge.textContent = 'OFFLINE';
      if (sbTitle) sbTitle.textContent = 'Server Unreachable';
      if (sbPing) sbPing.textContent = 'Click Verify to retry';
      if (auditBox && !this._hasAuditStreamLoaded) {
        this._hasAuditStreamLoaded = true;
        this.renderAuditStream([]);
      }
      this.refreshDashboardAnalytics();
    }
  }

  async renderTodayNocCoverageRadar() {
    const today = getIstNow();
    const todayDay = today.getDate();
    const todayYear = today.getFullYear();
    const todayMonth = today.getMonth() + 1;
    const todayPeriodKey = `${todayYear}-${String(todayMonth).padStart(2, '0')}`;

    const dateLabel = document.getElementById('radarDateLabel');
    const morningContainer = document.getElementById('radarMorningEngineers');
    const afternoonContainer = document.getElementById('radarAfternoonEngineers');
    const nightContainer = document.getElementById('radarNightEngineers');
    const noDutyContainer = document.getElementById('radarNoDutyEngineers');

    // Backward compatibility anchors
    const fsContainer = document.getElementById('radarFsEngineers');
    const fgContainer = document.getElementById('radarFgEngineers');
    const ssContainer = document.getElementById('radarSsEngineers');
    const nsContainer = document.getElementById('radarNsEngineers');
    const offContainer = document.getElementById('radarOffEngineers');

    if (!morningContainer && !fsContainer) return;

    const radarContainers = [morningContainer, afternoonContainer, nightContainer, noDutyContainer].filter(Boolean);
    const setRadarLoading = () => {
      if (morningContainer) morningContainer.innerHTML = renderRadarSkeleton(2, 'rx-shimmer-emerald');
      if (afternoonContainer) afternoonContainer.innerHTML = renderRadarSkeleton(1, 'rx-shimmer-amber');
      if (nightContainer) nightContainer.innerHTML = renderRadarSkeleton(1, 'rx-shimmer-indigo');
      if (noDutyContainer) noDutyContainer.innerHTML = renderRadarSkeleton(2, 'rx-shimmer-slate');
      radarContainers.forEach(c => setBusy(c, true));
      announceLoading('radarLoadingStatus', 'Loading today\'s shift coverage');
    };

    let sourceRoster = [];
    if (this.state.currentYear === todayYear && this.state.currentMonth === todayMonth && this.state.gridRoster && this.state.gridRoster.length > 0 && !this._isInitialSyncPending) {
      this.state.todayRosterKey = todayPeriodKey;
      this.state.todayRoster = this.state.gridRoster;
      sourceRoster = this.state.gridRoster;
    } else if (this.state.todayRosterKey === todayPeriodKey && this.state.todayRoster && this.state.todayRoster.length > 0) {
      sourceRoster = this.state.todayRoster;
    } else {
      setRadarLoading();
      // Explicitly load current month roster from MongoDB Atlas to guarantee zero synthetic or mismatched data
      try {
        const remoteDoc = await this.atlasService.getRoster(todayPeriodKey);
        if (remoteDoc && remoteDoc.engineers && remoteDoc.engineers.length > 0) {
          const totalDays = new Date(todayYear, todayMonth, 0).getDate();
          this.state.todayRosterKey = todayPeriodKey;
          this.state.todayRoster = remoteDoc.engineers.map(e => {
            let shifts = e.shifts;
            if (shifts && !Array.isArray(shifts) && typeof shifts === 'object') {
              shifts = shiftsMapToArray(shifts, totalDays);
            }
            return {
              id: e.engineer_id || e.id,
              name: e.name,
              shifts: Array.isArray(shifts) ? [...shifts] : []
            };
          });
          sourceRoster = this.state.todayRoster;
        }
      } catch (eRadar) {
        console.warn('[CoverageRadar] Failed to fetch current month roster:', eRadar);
      }
    }

    if (dateLabel) {
      dateLabel.textContent = `Live shift assignments for today: ${todayFormatted('long')}`;
    }

    const morningList = [];
    const afternoonList = [];
    const nightList = [];
    const noDutyList = [];

    const dIdx = todayDay - 1;
    sourceRoster.forEach(eng => {
      const shift = String(eng.shifts && eng.shifts[dIdx] !== undefined ? eng.shifts[dIdx] : '').trim().toUpperCase();
      if (!shift) return;
      if (['FS', 'FG', 'G', 'SG'].includes(shift)) {
        morningList.push({ name: eng.name, code: shift });
      } else if (shift === 'SS') {
        afternoonList.push({ name: eng.name, code: shift });
      } else if (shift === 'NS') {
        nightList.push({ name: eng.name, code: shift });
      } else {
        noDutyList.push({ name: eng.name, code: shift });
      }
    });

    // Sort Morning Shift strictly by shift start timing: FS (07:30) -> FG (08:30) -> G (09:30) -> SG (11:00)
    const morningShiftOrder = { 'FS': 1, 'FG': 2, 'G': 3, 'SG': 4 };
    morningList.sort((a, b) => {
      const rankA = morningShiftOrder[a.code] || 99;
      const rankB = morningShiftOrder[b.code] || 99;
      if (rankA !== rankB) return rankA - rankB;
      return (a.name || '').localeCompare(b.name || '');
    });

    // Sort No Duty strictly by required priority: OFF -> SW* -> L -> others
    const getNoDutyRank = (code) => {
      if (code === 'OFF') return 1;
      if (code && code.startsWith('SW')) return 2;
      if (code === 'L') return 3;
      return 4;
    };
    noDutyList.sort((a, b) => {
      const rankA = getNoDutyRank(a.code);
      const rankB = getNoDutyRank(b.code);
      if (rankA !== rankB) return rankA - rankB;
      return (a.name || '').localeCompare(b.name || '');
    });

    // Sort Afternoon & Night engineers alphabetically by name
    afternoonList.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    nightList.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    const createPill = (item, bgClass, textClass, badgeBgClass) => {
      const div = document.createElement('div');
      div.className = `flex items-center justify-between px-2.5 py-1.5 rounded-lg ${bgClass} ${textClass} text-xs font-bold border border-current/20 shadow-2xs`;
      div.innerHTML = `
        <div class="flex items-center gap-1.5 truncate">
          <span class="w-1.5 h-1.5 rounded-full bg-current shrink-0"></span>
          <span class="truncate">${escapeHtml(item.name)}</span>
        </div>
        <span class="text-[10px] font-mono font-black px-1.5 py-0.5 rounded ${badgeBgClass} ml-1 shrink-0">${escapeHtml(item.code)}</span>
      `;
      return div;
    };

    // 1. Morning Shift: FS, FG, G, SG
    if (morningContainer) {
      morningContainer.innerHTML = '';
      if (morningList.length === 0) {
        morningContainer.innerHTML = '<div class="text-[11px] text-slate-400 italic">No engineers assigned</div>';
      } else {
        morningList.forEach(item => {
          morningContainer.appendChild(createPill(
            item,
            'bg-emerald-100 dark:bg-emerald-950/60',
            'text-emerald-950 dark:text-emerald-100',
            'bg-emerald-200/80 dark:bg-emerald-800 text-emerald-900 dark:text-emerald-100'
          ));
        });
      }
    }

    // 2. Afternoon Shift: SS
    if (afternoonContainer) {
      afternoonContainer.innerHTML = '';
      if (afternoonList.length === 0) {
        afternoonContainer.innerHTML = '<div class="text-[11px] text-slate-400 italic">No engineers assigned</div>';
      } else {
        afternoonList.forEach(item => {
          afternoonContainer.appendChild(createPill(
            item,
            'bg-amber-100 dark:bg-amber-950/60',
            'text-amber-950 dark:text-amber-100',
            'bg-amber-200/80 dark:bg-amber-800 text-amber-900 dark:text-amber-100'
          ));
        });
      }
    }

    // 3. Night Shift: NS
    if (nightContainer) {
      nightContainer.innerHTML = '';
      if (nightList.length === 0) {
        nightContainer.innerHTML = '<div class="text-[11px] text-slate-400 italic">No engineers assigned</div>';
      } else {
        nightList.forEach(item => {
          nightContainer.appendChild(createPill(
            item,
            'bg-indigo-100 dark:bg-slate-800',
            'text-indigo-950 dark:text-indigo-100',
            'bg-indigo-200/80 dark:bg-indigo-900 text-indigo-900 dark:text-indigo-200'
          ));
        });
      }
    }

    // 4. No Duty: OFF, L, SW*
    if (noDutyContainer) {
      noDutyContainer.innerHTML = '';
      if (noDutyList.length === 0) {
        noDutyContainer.innerHTML = '<div class="text-[11px] text-slate-400 italic">No engineers resting</div>';
      } else {
        noDutyList.forEach(item => {
          noDutyContainer.appendChild(createPill(
            item,
            'bg-slate-100 dark:bg-slate-800/80',
            'text-slate-900 dark:text-slate-100',
            'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200'
          ));
        });
      }
    }

    radarContainers.forEach(c => {
      setBusy(c, false);
      triggerReveal(c);
    });
    this.applyRadarSearchFilter();
    const totalAssigned = morningList.length + afternoonList.length + nightList.length;
    announceLoading('radarLoadingStatus', `Coverage loaded: ${totalAssigned} on duty, ${noDutyList.length} resting`);
  }

  applyRadarSearchFilter() {
    const q = String(this._dashSearchQuery || '').trim().toLowerCase();
    const ids = ['radarMorningEngineers', 'radarAfternoonEngineers', 'radarNightEngineers', 'radarNoDutyEngineers'];
    ids.forEach(id => {
      const container = document.getElementById(id);
      if (!container) return;
      Array.from(container.children).forEach(child => {
        if (!q) {
          child.style.display = '';
          return;
        }
        const txt = String(child.textContent || '').toLowerCase();
        child.style.display = txt.includes(q) ? '' : 'none';
      });
    });
  }

  renderWorkloadMatrixView() {
    const container = document.getElementById('dashWorkloadMatrixContainer');
    if (!container) return;
    const periodKey = `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
    const roster = (Array.isArray(this.state.gridRoster) && this.state.gridRoster.length > 0)
      ? this.state.gridRoster
      : (this.state.todayRoster || []);
    const rows = computeEngineerWorkload(roster, this.state.totalDays);
    const badge = document.getElementById('dashWorkloadPeriodBadge');
    if (badge) badge.textContent = monthLabel(periodKey, 'short');
    renderWorkloadMatrix(container, rows, {
      searchQuery: this._dashSearchQuery || '',
      onSelectEngineer: () => this.switchTab('matrix')
    });
  }

  refreshDashboardAnalytics() {
    const periodKey = `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
    const periodShort = monthLabel(periodKey, 'short');
    const rosterForMonth = (Array.isArray(this.state.gridRoster) && this.state.gridRoster.length > 0)
      ? this.state.gridRoster
      : (this.state.todayRoster || []);

    const kpis = computeDashboardKpis({
      gridRoster: rosterForMonth,
      todayRoster: this.state.todayRoster || rosterForMonth,
      engineersList: this.state.engineersList || [],
      auditState: this.state.auditState,
      totalDays: this.state.totalDays
    });

    // 1. Active Engineers KPI
    const kpiEngEl = document.getElementById('kpiActiveEngineers');
    const kpiEngDelta = document.getElementById('kpiTotalEngDelta');
    const kpiEngSub = document.getElementById('kpiActiveEngineersSub');
    if (kpiEngEl) animateCountUp(kpiEngEl, kpis.activeEngineers);
    if (kpiEngDelta) kpiEngDelta.textContent = kpis.resignedCount > 0 ? `/ ${kpis.totalEngineers}` : '';
    if (kpiEngSub) {
      kpiEngSub.textContent = kpis.resignedCount > 0
        ? `${kpis.resignedCount} inactive · Team directory`
        : `${kpis.totalEngineers} total in directory`;
    }

    // 2. On Duty Today KPI
    const kpiDutyEl = document.getElementById('kpiOnDutyToday');
    const kpiDutyPct = document.getElementById('kpiOnDutyPct');
    const kpiDutySub = document.getElementById('kpiOnDutySub');
    if (kpiDutyEl) animateCountUp(kpiDutyEl, kpis.onDutyToday);
    if (kpiDutyPct) {
      const denom = Math.max(1, kpis.assignedToday);
      kpiDutyPct.textContent = kpis.assignedToday > 0 ? `(${Math.round((kpis.onDutyToday / denom) * 100)}%)` : '';
    }
    if (kpiDutySub) {
      kpiDutySub.textContent = kpis.assignedToday > 0
        ? `Day ${kpis.dayToday} · Night ${kpis.nightToday} · Off ${kpis.offToday}`
        : 'Awaiting today’s roster';
    }

    // 3. Rule Compliance % KPI + circular SVG ring
    const kpiCompEl = document.getElementById('kpiCompliancePct');
    const kpiCompSub = document.getElementById('kpiComplianceSub');
    const ringEl = document.getElementById('kpiComplianceRing');
    const ringText = document.getElementById('kpiComplianceRingText');
    const circumference = 113.1;
    if (kpis.compliancePct !== null) {
      if (kpiCompEl) animateCountUp(kpiCompEl, kpis.compliancePct, { suffix: '%', decimals: 1 });
      if (kpiCompSub) kpiCompSub.textContent = `${kpis.compliantDays} of ${kpis.totalDays} days clean`;
      if (ringEl) {
        const offset = circumference - (kpis.compliancePct / 100) * circumference;
        ringEl.style.strokeDashoffset = offset.toFixed(1);
        ringEl.style.stroke = kpis.compliancePct >= 95 ? '#10b981' : kpis.compliancePct >= 80 ? '#f59e0b' : '#f43f5e';
      }
      if (ringText) ringText.textContent = `${Math.round(kpis.compliancePct)}%`;
    } else {
      if (kpiCompEl) kpiCompEl.textContent = '—';
      if (kpiCompSub) kpiCompSub.textContent = 'Load roster to audit';
      if (ringEl) ringEl.style.strokeDashoffset = String(circumference);
      if (ringText) ringText.textContent = '—';
    }

    // 4. Rule Alerts / Violations KPI + Sidebar Badge
    const kpiViolEl = document.getElementById('kpiViolationsCount');
    const kpiViolDelta = document.getElementById('kpiViolationsDelta');
    const kpiViolSub = document.getElementById('kpiViolationsSub');
    const sbViolBadge = document.getElementById('sidebarViolationBadge');
    if (kpiViolEl) animateCountUp(kpiViolEl, kpis.hasData ? kpis.violationCount : null);
    if (kpiViolDelta) {
      kpiViolDelta.textContent = kpis.hasData && kpis.violationCount === 0 ? 'Clear' : '';
      kpiViolDelta.className = `rx-kpi-delta ${kpis.violationCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`;
    }
    if (kpiCompEl && kpis.compliancePct !== null) {
      if (kpiCompSub) kpiCompSub.textContent = `${kpis.compliantDays} of ${kpis.totalDays} days OK`;
    }
    if (kpiViolSub) {
      kpiViolSub.textContent = !kpis.hasData
        ? 'No schedule loaded'
        : kpis.violationCount > 0
          ? `${kpis.issueDays} issue · ${kpis.minorDays} minor days`
          : 'All NS/FS/SS/Day targets met';
    }
    if (sbViolBadge) {
      if (kpis.hasData && kpis.violationCount > 0) {
        sbViolBadge.textContent = String(kpis.violationCount);
        sbViolBadge.classList.remove('hidden', 'is-ok');
      } else {
        sbViolBadge.classList.add('hidden');
      }
    }

    // 5. Night Shift Load KPI
    const kpiNsEl = document.getElementById('kpiNightLoadTotal');
    const kpiNsUnit = document.getElementById('kpiNightLoadUnit');
    const kpiNsSub = document.getElementById('kpiNightLoadSub');
    if (kpiNsEl) animateCountUp(kpiNsEl, kpis.hasData ? kpis.nightMonthTotal : null);
    if (kpiNsUnit) kpiNsUnit.textContent = kpis.hasData ? 'NS' : '';
    if (kpiNsSub) {
      kpiNsSub.textContent = kpis.hasData
        ? `Avg ${kpis.nightAvgPerEng} / engineer (${periodShort})`
        : 'Monthly NS balance';
    }

    // Update Quick Export period labels
    const quickPill = document.getElementById('dashQuickPeriodPill');
    const exportSub = document.getElementById('dashExportTileSub');
    if (quickPill) quickPill.textContent = periodShort;
    if (exportSub) exportSub.textContent = `Download ${periodShort} Excel / CSV / App Sheet`;

    // Render Daily Coverage Trend Chart
    const rangeMode = this._dashTrendRange || 'month';
    const series = computeCoverageSeries({
      roster: rosterForMonth,
      periodKey,
      totalDays: this.state.totalDays,
      rangeMode
    });
    const trendEl = document.getElementById('dashCoverageTrendChart');
    renderCoverageTrendChart(trendEl, series, { periodTitle: periodShort });

    const trendDayPill = document.getElementById('trendPillDayAvg');
    const trendOffPill = document.getElementById('trendPillOffAvg');
    const trendNsPill = document.getElementById('trendPillNightTotal');
    const trendStatusPill = document.getElementById('trendPillCoverageStatus');
    if (series.length > 0 && series.some(p => p.total > 0)) {
      const avgDay = (series.reduce((s, p) => s + p.dayDesk, 0) / series.length).toFixed(1);
      const avgOff = (series.reduce((s, p) => s + p.offLeave, 0) / series.length).toFixed(1);
      const nsSum = series.reduce((s, p) => s + p.night, 0);
      const issues = series.filter(p => p.verification.status === 'issue').length;
      const minors = series.filter(p => p.verification.status === 'minor').length;
      if (trendDayPill) trendDayPill.textContent = `Avg Day: ${avgDay}`;
      if (trendOffPill) trendOffPill.textContent = `Avg Off/L: ${avgOff}`;
      if (trendNsPill) trendNsPill.textContent = `NS: ${nsSum}`;
      if (trendStatusPill) {
        trendStatusPill.classList.remove('hidden', 'rx-stat-pill--emerald', 'rx-stat-pill--amber', 'rx-stat-pill--rose', 'rx-stat-pill--slate');
        if (issues > 0) {
          trendStatusPill.classList.add('rx-stat-pill--rose');
          trendStatusPill.textContent = `${issues} Issue · ${minors} Minor`;
        } else if (minors > 0) {
          trendStatusPill.classList.add('rx-stat-pill--amber');
          trendStatusPill.textContent = `${minors} Minor`;
        } else {
          trendStatusPill.classList.add('rx-stat-pill--emerald');
          trendStatusPill.textContent = 'All Days OK';
        }
      }
    } else {
      if (trendDayPill) trendDayPill.textContent = 'Avg Day: —';
      if (trendOffPill) trendOffPill.textContent = 'Avg Off/L: —';
      if (trendNsPill) trendNsPill.textContent = 'NS: —';
      if (trendStatusPill) trendStatusPill.classList.add('hidden');
    }

    // Render Stacked Engineer Workload Matrix
    this.renderWorkloadMatrixView();
  }

  renderAuditStream(records) {
    const container = document.getElementById('dashboardAuditStreamContainer');
    if (!container) return;

    if (Array.isArray(records)) {
      this._lastAuditRecords = records;
    }

    setBusy(container, false);
    const tsEl = document.getElementById('auditStreamTimestamp');
    if (tsEl) {
      const istNowStr = getIstNow().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
      tsEl.textContent = `Last checked: ${istNowStr} IST`;
    }
    try {
      const source = Array.isArray(records) ? records : [];
      if (source.length === 0) {
        container.innerHTML = `
          <div class="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-center text-slate-400 text-xs font-medium">
            <i class="ph ph-clock-counter-clockwise text-2xl mb-1 text-slate-300 dark:text-slate-600 block"></i>
            No recent audit events recorded for this operational cycle
          </div>
        `;
        announceLoading('auditStreamLoadingStatus', 'No recent audit events recorded');
        return;
      }

      const q = String(this._dashSearchQuery || '').trim().toLowerCase();
      const filtered = q
        ? source.filter(rec => `${rec.engineer_name || ''} ${rec.username || ''} ${rec.action || ''} ${rec.platform || ''} ${rec.device || ''}`.toLowerCase().includes(q))
        : source;

      if (filtered.length === 0) {
        container.innerHTML = `<div class="rx-search-empty-note">No audit events match “${escapeHtml(this._dashSearchQuery)}”.</div>`;
        return;
      }

      container.innerHTML = '';
      triggerReveal(container);
      filtered.slice(0, 30).forEach(rec => {
        try {
          const isAndroid = rec.platform === 'Android App';
          const deviceStr = rec.device || (rec.details && rec.details.device) || '';
          const deviceBadge = deviceStr ? `<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-200/80 dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-mono font-medium">${escapeHtml(deviceStr)}</span>` : '';
          const row = document.createElement('div');
          row.className = 'flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/55 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-xs transition';
          row.innerHTML = `
            <div class="flex items-center gap-2 flex-wrap min-w-0">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isAndroid ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800' : 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-800'}">
                ${escapeHtml(rec.platform || 'Web Portal')}
              </span>
              ${deviceBadge}
              <span class="font-bold text-slate-900 dark:text-slate-100">${escapeHtml(rec.engineer_name || rec.username || 'System')}</span>
              <span class="text-slate-500 dark:text-slate-400">• ${escapeHtml(rec.action || 'Activity Event')}</span>
            </div>
            <span class="text-slate-500 dark:text-slate-400 font-mono text-[11px] shrink-0">${escapeHtml(rec.datetime || '')}</span>
          `;
          container.appendChild(row);
        } catch (itemErr) {
          console.warn('Error rendering audit record:', itemErr, rec);
        }
      });
    } catch (err) {
      console.error('Failed to render audit stream:', err);
      container.innerHTML = `
        <div class="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-center text-slate-400 text-xs font-medium">
          <i class="ph ph-warning text-2xl mb-1 text-amber-400 block"></i>
          Audit stream temporarily unavailable
        </div>
      `;
    }
  }

  async loadDiagnosticsTerminal() {
    const box = document.getElementById('tabTerminalLogsBox');
    if (!box) return;
    try {
      const res = await this.atlasService.getServerLogs();
      if (res && Array.isArray(res.logs) && res.logs.length > 0) {
        box.innerHTML = '';
        res.logs.forEach(line => {
          const p = document.createElement('div');
          p.textContent = line;
          if (line.includes('ERROR')) p.className = 'text-red-400';
          else if (line.includes('WARN')) p.className = 'text-amber-300';
          else if (line.includes('SUCCESS') || line.includes('CONNECTED')) p.className = 'text-emerald-300 font-bold';
          else p.className = 'text-slate-300';
          box.appendChild(p);
        });
        box.scrollTop = box.scrollHeight;
      } else {
        box.innerHTML = '<div class="text-slate-500">[LOG BUFFER EMPTY - NO RECENT SERVER LOGS]</div>';
      }
    } catch (e) {
      box.innerHTML = `<div class="text-red-400">[ERROR FETCHING SERVER LOGS: ${e.message}]</div>`;
    }
  }

  async refreshDiagnosticsPanel() {
    const telGrid = document.getElementById('diagnosticsTelemetryGrid');
    if (telGrid && !this._hasTelemetryLoaded) setBusy(telGrid, true);
    try {
      const [serverTel, userTel] = await Promise.all([
        this.atlasService.getServerTelemetry(),
        this.atlasService.getUserTelemetry()
      ]);
      if (serverTel) {
        const uptimeEl = document.getElementById('telemetryUptime');
        if (uptimeEl) uptimeEl.textContent = serverTel.uptime_formatted || `${serverTel.uptime_seconds}s`;

        const envEl = document.getElementById('telemetryEnv');
        if (envEl && serverTel.environment) {
          envEl.textContent = `Python ${serverTel.environment.python_version} • ${serverTel.environment.os_platform}`;
        }

        const pingEl = document.getElementById('telemetryPing');
        if (pingEl && serverTel.atlas) {
          pingEl.textContent = `${serverTel.atlas.ping_ms} ms`;
        }

        const atlasStatusEl = document.getElementById('telemetryAtlasStatus');
        if (atlasStatusEl && serverTel.atlas) {
          const isOnline = serverTel.atlas.status.includes('CONNECTED');
          atlasStatusEl.textContent = isOnline ? 'ONLINE' : 'OFFLINE';
          atlasStatusEl.className = isOnline
            ? 'text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase'
            : 'text-[9px] font-bold text-rose-600 dark:text-rose-400 uppercase';
        }

        const collEl = document.getElementById('telemetryCollections');
        if (collEl && serverTel.atlas && serverTel.atlas.collections) {
          const c = serverTel.atlas.collections;
          collEl.textContent = `Eng: ${c.engineers || 0} • Rosters: ${c.rosters || 0}`;
        }

        const memEl = document.getElementById('telemetryMemory');
        if (memEl) {
          memEl.textContent = serverTel.memory_rss_mb ? `${serverTel.memory_rss_mb} MB` : 'Dynamic RSS';
        }

        const netEl = document.getElementById('telemetryNetwork');
        if (netEl && serverTel.network) {
          const isRend = serverTel.environment?.is_render ? 'Render Cloud' : 'Host LAN';
          netEl.textContent = `Port ${serverTel.network.port} • ${isRend}`;
        }

        this.renderDiagnosticsBuildAndDbStats(serverTel);
      }

      if (userTel) {
        const totalUsersEl = document.getElementById('telemetryTotalUsers');
        if (totalUsersEl) totalUsersEl.textContent = `${userTel.total_engineers} Engineers`;

        const platEl = document.getElementById('telemetryPlatforms');
        if (platEl && userTel.platform_breakdown) {
          platEl.textContent = `Web: ${userTel.platform_breakdown['Web Portal'] || 0} • App: ${userTel.platform_breakdown['Android App'] || 0}`;
        }

        const act24El = document.getElementById('telemetryActive24h');
        if (act24El && userTel.active_windows) {
          act24El.textContent = `${userTel.active_windows.last_24h || 0} Active (24h)`;
        }

        const winEl = document.getElementById('telemetryActiveWindows');
        if (winEl && userTel.active_windows) {
          winEl.textContent = `1h: ${userTel.active_windows.last_1h || 0} • 7d: ${userTel.active_windows.last_7d || 0}`;
        }
      }

      if (telGrid && (serverTel || userTel)) {
        this._hasTelemetryLoaded = true;
        setBusy(telGrid, false);
        triggerReveal(telGrid);
      }

      if (!this.diagnosticsLogsCollapsed) {
        await this.loadDiagnosticsTerminal();
      }
    } catch (e) {
      if (telGrid) setBusy(telGrid, false);
      console.warn('Failed to refresh diagnostics panel:', e);
    }
  }

  renderDiagnosticsBuildAndDbStats(serverTel) {
    if (!serverTel) return;

    // 1. Build & Architecture Specs
    const build = serverTel.build || {};
    const versionStr = build.server_version || serverTel.version || '2.23.1';
    const buildCode = build.build_code || 283;
    const gitBranch = build.git_branch || 'main';
    const gitCommit = build.git_commit || 'HEAD';
    const deployEnv = build.deployed_environment || (serverTel.environment?.is_render ? 'Render Cloud Production' : 'Local Host');
    const apiUrl = build.production_api || 'https://api.rosterx.online';
    const runtime = build.python_runtime || `Python ${serverTel.environment?.python_version || '3.11.9'} • ${serverTel.environment?.os_platform || 'Linux'}`;

    const sVerEl = document.getElementById('diagServerVersion');
    if (sVerEl) sVerEl.textContent = `v${versionStr}`;

    const sCodeEl = document.getElementById('diagServerBuildCode');
    if (sCodeEl) sCodeEl.textContent = `Build Code: ${buildCode}`;

    const aBuildEl = document.getElementById('diagAndroidBuild');
    if (aBuildEl) aBuildEl.textContent = `v${versionStr} (Build ${buildCode})`;

    const envBadgeEl = document.getElementById('diagDeployEnvBadge');
    if (envBadgeEl) envBadgeEl.textContent = deployEnv;

    const gBranchEl = document.getElementById('diagGitBranch');
    if (gBranchEl) gBranchEl.textContent = `branch: ${gitBranch}`;

    const gCommitEl = document.getElementById('diagGitCommit');
    if (gCommitEl) gCommitEl.textContent = `Commit: ${gitCommit}`;

    const aUrlEl = document.getElementById('diagApiUrl');
    if (aUrlEl) {
      aUrlEl.textContent = apiUrl;
      aUrlEl.href = apiUrl;
    }

    const rPlatformEl = document.getElementById('diagRuntimePlatform');
    if (rPlatformEl) rPlatformEl.textContent = runtime;

    // 2. Database Storage Summary Pills
    const storage = serverTel.atlas?.storage || {};
    const totSzEl = document.getElementById('diagDbTotalSize');
    if (totSzEl) totSzEl.textContent = storage.total_size_formatted || '-- MB';

    const datSzEl = document.getElementById('diagDbDataSize');
    if (datSzEl) datSzEl.textContent = storage.data_size_formatted || '-- KB';

    const idxSzEl = document.getElementById('diagDbIndexSize');
    if (idxSzEl) idxSzEl.textContent = storage.index_size_formatted || '-- KB';

    // 3. Database Collections Table Breakdown
    const tbody = document.getElementById('diagCollectionsTableBody');
    if (tbody) {
      const tables = serverTel.atlas?.tables || [];
      if (tables.length > 0) {
        const getCollectionIcon = (name) => {
          if (name.includes('engineer')) return '<i class="ph ph-users text-indigo-500 mr-1.5 text-sm"></i>';
          if (name.includes('roster')) return '<i class="ph ph-calendar text-emerald-500 mr-1.5 text-sm"></i>';
          if (name.includes('notification')) return '<i class="ph ph-bell text-amber-500 mr-1.5 text-sm"></i>';
          if (name.includes('audit')) return '<i class="ph ph-shield-check text-blue-500 mr-1.5 text-sm"></i>';
          if (name.includes('broadcast')) return '<i class="ph ph-megaphone text-purple-500 mr-1.5 text-sm"></i>';
          if (name.includes('leave')) return '<i class="ph ph-calendar-x text-rose-500 mr-1.5 text-sm"></i>';
          if (name.includes('credential')) return '<i class="ph ph-key text-teal-500 mr-1.5 text-sm"></i>';
          if (name.includes('policy') || name.includes('rule')) return '<i class="ph ph-scales text-cyan-500 mr-1.5 text-sm"></i>';
          return '<i class="ph ph-database text-slate-400 mr-1.5 text-sm"></i>';
        };

        tbody.innerHTML = tables.map(t => `
          <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
            <td class="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-200 flex items-center">
              ${getCollectionIcon(t.name)}
              <span class="font-bold">${t.name}</span>
            </td>
            <td class="py-2.5 px-3 text-center">
              <span class="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[10px] border border-slate-200 dark:border-slate-700">
                ${Number(t.count || 0).toLocaleString()} docs
              </span>
            </td>
            <td class="py-2.5 px-3 text-right text-slate-600 dark:text-slate-400">
              ${t.data_size_formatted || '0 B'}
            </td>
            <td class="py-2.5 px-3 text-right text-purple-600 dark:text-purple-400 font-bold">
              ${t.index_size_formatted || '0 B'}
            </td>
            <td class="py-2.5 px-3 text-right text-emerald-600 dark:text-emerald-400 font-black">
              ${t.total_size_formatted || '0 B'}
            </td>
            <td class="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400 text-[10px]">
              ${t.avg_doc_size_formatted || '0 B'}
            </td>
          </tr>
        `).join('');
      } else {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" class="py-4 text-center text-slate-500 font-sans text-xs">
              No collection storage telemetry available from cluster.
            </td>
          </tr>
        `;
      }
    }
  }

  toggleDiagnosticsTerminal() {
    this.diagnosticsLogsCollapsed = !this.diagnosticsLogsCollapsed;
    this.updateDiagnosticsTerminalCollapsibleState();
  }

  updateDiagnosticsTerminalCollapsibleState() {
    const wrapper = document.getElementById('tabTerminalLogsWrapper');
    const chevron = document.getElementById('diagTerminalChevron');
    const toggleBtnText = document.getElementById('btnToggleTerminalLogsText');
    const badge = document.getElementById('diagStreamStatusBadge');
    const dot = document.getElementById('diagStreamPulseDot');

    if (this.diagnosticsLogsCollapsed) {
      if (wrapper) wrapper.classList.add('hidden');
      if (chevron) chevron.className = 'ph ph-caret-down text-xs transition-transform duration-200';
      if (toggleBtnText) toggleBtnText.textContent = 'Expand Stream';
      if (badge) {
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700';
        badge.textContent = 'STREAM PAUSED';
      }
      if (dot) {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-slate-500';
      }
      this.stopDiagnosticsLivePolling();
    } else {
      if (wrapper) wrapper.classList.remove('hidden');
      if (chevron) chevron.className = 'ph ph-caret-up text-xs transition-transform duration-200';
      if (toggleBtnText) toggleBtnText.textContent = 'Collapse Stream';
      if (badge) {
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40';
        badge.textContent = '● LIVE STREAMING';
      }
      if (dot) {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse';
      }
      this.loadDiagnosticsTerminal();
      this.startDiagnosticsLivePolling();
    }
  }

  startDiagnosticsLivePolling() {
    if (this.diagnosticsLogInterval) return;
    this.diagnosticsLogInterval = setInterval(() => {
      if (this.activeTab === 'diagnostics' && this.activeAdminHub === 'diagnostics' && !this.diagnosticsLogsCollapsed) {
        this.loadDiagnosticsTerminal();
      } else {
        this.stopDiagnosticsLivePolling();
      }
    }, 4000);
  }

  stopDiagnosticsLivePolling() {
    if (this.diagnosticsLogInterval) {
      clearInterval(this.diagnosticsLogInterval);
      this.diagnosticsLogInterval = null;
    }
  }

  renderSwapsTabQueue() {
    const list = document.getElementById('tabSwapsQueueList');
    if (!list) return;
    const swaps = this.state.manualSwaps || [];
    if (swaps.length === 0) {
      list.innerHTML = `
        <div class="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-slate-400 text-xs font-medium">
          <i class="ph ph-arrows-clockwise text-2xl mb-1 text-slate-300 block"></i>
          No Active Swap Records in Queue
        </div>
      `;
      return;
    }
    list.innerHTML = '';
    swaps.forEach(s => {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between p-3.5 rounded-xl bg-amber-50/50 border border-amber-200 text-xs';
      row.innerHTML = `
        <div class="flex items-center gap-3">
          <div class="w-7 h-7 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
            <i class="ph ph-arrows-left-right text-sm"></i>
          </div>
          <div>
            <span class="font-extrabold text-slate-900">${s.requestor} ↔ ${s.targetEngineer}</span>
            <div class="text-[11px] text-slate-500">Day ${s.requestorDay} (${s.requestorShift}) exchanged with Day ${s.targetDay} (${s.targetShift})</div>
          </div>
        </div>
        <span class="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
          Validated
        </span>
      `;
      list.appendChild(row);
    });
  }

  escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  renderTeamTab() {
    const list = document.getElementById('tabTeamDirectoryList');
    if (!list) return;
    if (this._isTeamSyncPending && (!Array.isArray(this.state.engineersList) || this.state.engineersList.length === 0)) {
      setBusy(list, true);
      list.innerHTML = renderTeamDirectorySkeleton(5);
      return;
    }
    setBusy(list, false);
    const engineers = this.state.engineersList || [];
    if (engineers.length === 0) {
      list.innerHTML = `
        <div class="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center text-slate-400 dark:text-slate-500 text-xs font-medium">
          <i class="ph ph-users text-2xl mb-1 text-slate-300 dark:text-slate-600 block"></i>
          No Registered Engineers Found
        </div>
      `;
      return;
    }
    list.innerHTML = '';
    triggerReveal(list);
    engineers.forEach(eng => {
      const card = document.createElement('div');
      card.className = 'flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 transition text-xs flex-wrap gap-2';
      const roleColor = eng.role === 'admin' 
        ? 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-300 border-purple-300 dark:border-purple-700' 
        : (eng.role === 'manager' 
            ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700' 
            : 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border-blue-300 dark:border-blue-700');
      const statusColor = eng.status === 'Active' 
        ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700' 
        : 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700';
      const isShiftStaff = eng.role !== 'admin' && eng.role !== 'manager';
      const offsText = isShiftStaff 
        ? `Weekly Offs: ${Array.isArray(eng.default_weekly_offs) && eng.default_weekly_offs.length ? eng.default_weekly_offs.join(', ') : 'None'}` 
        : 'Non-Shift Operations';
      card.innerHTML = `
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black flex items-center justify-center text-xs overflow-hidden shrink-0">
            ${eng.profile_picture ? `<img src="${this.escapeHtml(eng.profile_picture)}" class="w-full h-full object-cover" alt="Avatar"/>` : this.escapeHtml((eng.name || 'E').substring(0, 2).toUpperCase())}
          </div>
          <div>
            <div class="flex items-center gap-2">
              <span class="font-bold text-slate-900 dark:text-white text-sm">${this.escapeHtml(toProperCase(eng.name))}</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${roleColor} uppercase">${this.escapeHtml(eng.role || 'engineer')}</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusColor}">${this.escapeHtml(eng.status || 'Active')}</span>
            </div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400 font-mono">@${this.escapeHtml(eng.username || eng.name?.toLowerCase().replace(/\\s+/g, '') || '')} • ${this.escapeHtml(offsText)}</div>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <button class="btn-edit-eng-tab px-3 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 cursor-pointer shadow-xs transition" data-id="${this.escapeHtml(eng.id)}">
            <i class="ph ph-pencil-simple text-blue-600 dark:text-blue-400"></i> Edit Profile
          </button>
        </div>
      `;
      const editBtn = card.querySelector('.btn-edit-eng-tab');
      if (editBtn) {
        editBtn.addEventListener('click', () => {
          this.openEngineerForm(eng);
        });
      }
      list.appendChild(card);
    });
  }

  cacheDomElements() {

    // Top Nav & Toolbar

    this.dom.searchInput = document.getElementById('searchInput');

    this.dom.monthSelect = document.getElementById('monthSelect');

    this.dom.btnPrevMonth = document.getElementById('btnPrevMonth');

    this.dom.btnNextMonth = document.getElementById('btnNextMonth');

    this.dom.activeMonthDisplay = document.getElementById('activeMonthDisplay');

    this.dom.periodLabelCell = document.getElementById('periodLabelCell');

    this.dom.syncBadgeIndicator = document.getElementById('syncBadgeIndicator');

    this.dom.syncBadgeText = document.getElementById('syncBadgeText');

    this.dom.engineerCountLabel = document.getElementById('engineerCountLabel');

    this.dom.activeTeamBadge = document.getElementById('activeTeamBadge');



    // Action Buttons

    this.dom.btnOpenConstraintsModal = document.getElementById('btnOpenConstraintsModal');

    this.dom.btnOpenTeamModal = document.getElementById('btnOpenTeamModal');

    this.dom.btnOpenSwapsModal = document.getElementById('btnOpenSwapsModal');

    this.dom.btnOpenAiModal = document.getElementById('btnOpenAiModal');

    this.dom.btnExportXlsx = document.getElementById('btnExportXlsx');

    this.dom.exportModal = document.getElementById('exportModal');

    this.dom.exportModalPeriodLabel = document.getElementById('exportModalPeriodLabel');

    this.dom.btnCloseExportModal = document.getElementById('btnCloseExportModal');

    this.dom.btnCancelExportModal = document.getElementById('btnCancelExportModal');

    this.dom.btnExportMonthGrid = document.getElementById('btnExportMonthGrid');

    this.dom.btnExportAppSheet = document.getElementById('btnExportAppSheet');

    this.dom.btnExportMonthGridPng = document.getElementById('btnExportMonthGridPng');

    this.dom.btnOpenImportModal = document.getElementById('btnOpenImportModal');

    this.dom.btnSaveAtlasDirect = document.getElementById('btnSaveAtlasDirect');
    this.dom.btnSaveDraftDirect = document.getElementById('btnSaveDraftDirect');
    this.dom.btnToolbarClearGrid = document.getElementById('btnToolbarClearGrid');
    this.dom.rosterStatusBadge = document.getElementById('rosterStatusBadge');
    this.dom.clearGridConfirmModal = document.getElementById('clearGridConfirmModal');
    this.dom.clearGridPeriodLabel = document.getElementById('clearGridPeriodLabel');
    this.dom.clearGridStatsLabel = document.getElementById('clearGridStatsLabel');
    this.dom.btnCancelClearGrid = document.getElementById('btnCancelClearGrid');
    this.dom.btnCancelClearGridX = document.getElementById('btnCancelClearGridX');
    this.dom.btnConfirmClearGrid = document.getElementById('btnConfirmClearGrid');

    this.dom.btnQuickEditRules = document.getElementById('btnQuickEditRules');



    // Recovery & Publish Confirmation Modals
    this.dom.btnOpenRecoveryModal = document.getElementById('btnOpenRecoveryModal');
    this.dom.btnOpenSwapDataModal = document.getElementById('btnOpenSwapDataModal');
    this.dom.swapDataPendingBadge = document.getElementById('swapDataPendingBadge');
    this.dom.swapDataModal = document.getElementById('swapDataModal');
    this.dom.swapDataModalTitle = document.getElementById('swapDataModalTitle');
    this.dom.swapDataModalSubtitle = document.getElementById('swapDataModalSubtitle');
    this.dom.swapModalSourceBadge = document.getElementById('swapModalSourceBadge');
    this.dom.btnSwapModalPrevMonth = document.getElementById('btnSwapModalPrevMonth');
    this.dom.swapModalMonthSelect = document.getElementById('swapModalMonthSelect');
    this.dom.btnSwapModalNextMonth = document.getElementById('btnSwapModalNextMonth');
    this.dom.swapDataModalBody = document.getElementById('swapDataModalBody');
    this.dom.btnCloseSwapDataModal = document.getElementById('btnCloseSwapDataModal');
    this.dom.btnCloseSwapDataFooter = document.getElementById('btnCloseSwapDataFooter');
    this.dom.btnSwapCarryAllPending = document.getElementById('btnSwapCarryAllPending');
    this.dom.btnSwapCarryAllLabel = document.getElementById('btnSwapCarryAllLabel');
    this.dom.recoveryModal = document.getElementById('recoveryModal');
    this.dom.recoveryModalDialog = document.getElementById('recoveryModalDialog');
    this.dom.recoveryModalTitle = document.getElementById('recoveryModalTitle');
    this.dom.recoveryModalPeriodLabel = document.getElementById('recoveryModalPeriodLabel');
    this.dom.btnCloseRecoveryModal = document.getElementById('btnCloseRecoveryModal');
    this.dom.btnCloseRecoveryModalFooter = document.getElementById('btnCloseRecoveryModalFooter');
    this.dom.recoveryListView = document.getElementById('recoveryListView');
    this.dom.recoveryListFooter = document.getElementById('recoveryListFooter');
    this.dom.recoverySnapshotsLoading = document.getElementById('recoverySnapshotsLoading');
    this.dom.recoveryPreviewPanel = document.getElementById('recoveryPreviewPanel');
    this.dom.recoveryPreviewFooter = document.getElementById('recoveryPreviewFooter');
    this.dom.recoveryPreviewMeta = document.getElementById('recoveryPreviewMeta');
    this.dom.recoveryPreviewLoading = document.getElementById('recoveryPreviewLoading');
    this.dom.recoveryPreviewTableContainer = document.getElementById('recoveryPreviewTableContainer');
    this.dom.recoveryPreviewChangedOnlyToggle = document.getElementById('recoveryPreviewChangedOnlyToggle');
    this.dom.btnBackToRecoveryList = document.getElementById('btnBackToRecoveryList');
    this.dom.btnExportPreviewSnapshot = document.getElementById('btnExportPreviewSnapshot');
    this.dom.btnRestorePreviewSnapshot = document.getElementById('btnRestorePreviewSnapshot');

    // Live Server Logs Terminal Modal
    this.dom.btnOpenLogsModal = document.getElementById('btnOpenLogsModal');
    this.dom.logsModal = document.getElementById('logsModal');
    this.dom.btnCloseLogsModal = document.getElementById('btnCloseLogsModal');
    this.dom.btnCloseLogsModalFooter = document.getElementById('btnCloseLogsModalFooter');
    this.dom.btnRefreshLogs = document.getElementById('btnRefreshLogs');
    this.dom.btnCopyLogs = document.getElementById('btnCopyLogs');
    this.dom.btnClearServerLogs = document.getElementById('btnClearServerLogs');
    this.dom.logsSearchInput = document.getElementById('logsSearchInput');
    this.dom.logsAutoRefreshCheckbox = document.getElementById('logsAutoRefreshCheckbox');
    this.dom.logsTerminalContainer = document.getElementById('logsTerminalContainer');
    this.dom.logsList = document.getElementById('logsList');
    this.dom.logsCountLabel = document.getElementById('logsCountLabel');
    this.dom.logsLoadingIndicator = document.getElementById('logsLoadingIndicator');
    this.dom.logsEmptyNotice = document.getElementById('logsEmptyNotice');
    this.dom.logsServerVersionBadge = document.getElementById('logsServerVersionBadge');

    this.dom.recoverySnapshotsEmpty = document.getElementById('recoverySnapshotsEmpty');
    this.dom.recoverySnapshotsList = document.getElementById('recoverySnapshotsList');



    this.dom.publishConfirmModal = document.getElementById('publishConfirmModal');

    this.dom.publishConfirmPeriod = document.getElementById('publishConfirmPeriod');

    this.dom.publishConfirmEngCount = document.getElementById('publishConfirmEngCount');

    this.dom.btnCancelPublishConfirm = document.getElementById('btnCancelPublishConfirm');

    this.dom.btnExecutePublishConfirm = document.getElementById('btnExecutePublishConfirm');



    // Shift Visibility Filter Elements

    this.dom.shiftFilterToolbar = document.getElementById('shiftFilterToolbar');

    this.dom.btnPresetAllShifts = document.getElementById('btnPresetAllShifts');

    this.dom.btnPresetSwOffNs = document.getElementById('btnPresetSwOffNs');

    this.dom.btnPresetNsOnly = document.getElementById('btnPresetNsOnly');

    this.dom.btnPresetOffOnly = document.getElementById('btnPresetOffOnly');

    this.dom.btnPresetSwOnly = document.getElementById('btnPresetSwOnly');

    this.dom.shiftFilterPillsContainer = document.getElementById('shiftFilterPillsContainer');

    this.dom.shiftFilterActiveBadge = document.getElementById('shiftFilterActiveBadge');

    this.dom.shiftFilterActiveText = document.getElementById('shiftFilterActiveText');

    this.dom.btnResetShiftFilter = document.getElementById('btnResetShiftFilter');



    // Active Rules Banner Text

    this.dom.ruleNightText = document.getElementById('ruleNightText');

    this.dom.ruleFsText = document.getElementById('ruleFsText');

    this.dom.ruleSsText = document.getElementById('ruleSsText');

    this.dom.ruleRestText = document.getElementById('ruleRestText');

    this.dom.ruleDirectivesSnippet = document.getElementById('ruleDirectivesSnippet');



    // Headers & Grid Table

    this.dom.headerDatesColTh = document.getElementById('headerDatesColTh');

    this.dom.headerDaysColTh = document.getElementById('headerDaysColTh');

    this.dom.headerDatesRow = document.getElementById('headerDatesRow');

    this.dom.headerDaysRow = document.getElementById('headerDaysRow');

    this.dom.headerDaysOfWeekRow = document.getElementById('headerDaysOfWeekRow');

    this.dom.rosterTableBody = document.getElementById('rosterTableBody');

    this.dom.footerDayColTd = document.getElementById('footerDayColTd');

    this.dom.footerNightColTd = document.getElementById('footerNightColTd');

    this.dom.coverageDayRow = document.getElementById('coverageDayRow');

    this.dom.coverageNightRow = document.getElementById('coverageNightRow');

    this.dom.footerTargetDay = document.getElementById('footerTargetDay');

    this.dom.footerTargetNs = document.getElementById('footerTargetNs');

    // Floating Batch Shift Action Bar
    this.dom.batchShiftActionBar = document.getElementById('batchShiftActionBar');
    this.dom.batchShiftSelectionCount = document.getElementById('batchShiftSelectionCount');
    this.dom.batchShiftButtonsContainer = document.getElementById('batchShiftButtonsContainer');
    this.dom.btnCancelBatchSelection = document.getElementById('btnCancelBatchSelection');



    // Real-Time Rule Audit Banner

    this.dom.ruleAuditAlertBanner = document.getElementById('ruleAuditAlertBanner');

    this.dom.ruleAuditSummaryText = document.getElementById('ruleAuditSummaryText');

    this.dom.ruleAuditChipsContainer = document.getElementById('ruleAuditChipsContainer');

    this.dom.btnViewAuditDetails = document.getElementById('btnViewAuditDetails');

    this.dom.auditDetailsModal = document.getElementById('auditDetailsModal');

    this.dom.btnCloseAuditDetails = document.getElementById('btnCloseAuditDetails');

    this.dom.btnCloseAuditDetailsFooter = document.getElementById('btnCloseAuditDetailsFooter');

    this.dom.auditDetailsList = document.getElementById('auditDetailsList');



    // MODAL 1: Team Directory Modal

    this.dom.teamModal = document.getElementById('teamModal');

    this.dom.btnCloseTeamModal = document.getElementById('btnCloseTeamModal');

    this.dom.btnAddNewEngineer = document.getElementById('btnAddNewEngineer');

    this.dom.teamTableBody = document.getElementById('teamTableBody');

    this.dom.engineerFormContainer = document.getElementById('engineerFormContainer');

    this.dom.engineerFormTitle = document.getElementById('engineerFormTitle');

    this.dom.btnCloseEngineerFormHeader = document.getElementById('btnCloseEngineerFormHeader');

    this.dom.btnResetEngineerForm = document.getElementById('btnResetEngineerForm');

    this.dom.formEngId = document.getElementById('formEngId');

    this.dom.formEngName = document.getElementById('formEngName');

    this.dom.formEngUsername = document.getElementById('formEngUsername');

    this.dom.formEngFullName = document.getElementById('formEngFullName');

    this.dom.formEngEmail = document.getElementById('formEngEmail');

    this.dom.formEngPhone = document.getElementById('formEngPhone');

    this.dom.formEngRole = document.getElementById('formEngRole');

    this.dom.formEngStatus = document.getElementById('formEngStatus');

    this.dom.formEngJoinDate = document.getElementById('formEngJoinDate');
    this.dom.formEngBirthday = document.getElementById('formEngBirthday');
    this.dom.formEngResignDate = document.getElementById('formEngResignDate');

    this.dom.formEngOff1 = document.getElementById('formEngOff1');

    this.dom.formEngOff2 = document.getElementById('formEngOff2');
    this.dom.formEngOffsContainer = document.getElementById('formEngOffsContainer');
    this.dom.formApprenticeOffPatternContainer = document.getElementById('formApprenticeOffPatternContainer');
    this.dom.formEngApprenticeOffPattern = document.getElementById('formEngApprenticeOffPattern');

    if (this.dom.formEngRole) {
      this.dom.formEngRole.addEventListener('change', () => {
        const r = (this.dom.formEngRole.value || '').toLowerCase();
        if (this.dom.formEngOffsContainer) {
          if (r === 'admin' || r === 'manager') {
            this.dom.formEngOffsContainer.classList.add('hidden');
          } else {
            this.dom.formEngOffsContainer.classList.remove('hidden');
          }
        }
        if (this.dom.formApprenticeOffPatternContainer) {
          if (r === 'apprentice') {
            this.dom.formApprenticeOffPatternContainer.classList.remove('hidden');
          } else {
            this.dom.formApprenticeOffPatternContainer.classList.add('hidden');
          }
        }
      });
    }

    this.dom.btnCancelEngineerForm = document.getElementById('btnCancelEngineerForm');

    this.dom.btnSaveEngineerForm = document.getElementById('btnSaveEngineerForm');

    this.dom.btnDeleteEngineerForm = document.getElementById('btnDeleteEngineerForm');



    // MODAL 2: Constraints Modal

    this.dom.constraintsModal = document.getElementById('constraintsModal');

    this.dom.btnCloseConstraintsModal = document.getElementById('btnCloseConstraintsModal');

    this.dom.cfgNightHeadcount = document.getElementById('cfgNightHeadcount');

    this.dom.cfgFsMin = document.getElementById('cfgFsMin');

    this.dom.cfgSsMin = document.getElementById('cfgSsMin');

    this.dom.cfgDaytimeOverlap = document.getElementById('cfgDaytimeOverlap');

    this.dom.cfgPostNightRest = document.getElementById('cfgPostNightRest');

    this.dom.cfgMaxConsecutive = document.getElementById('cfgMaxConsecutive');

    this.dom.cfgCustomDirectives = document.getElementById('cfgCustomDirectives');

    this.dom.btnSaveConstraints = document.getElementById('btnSaveConstraints');



    // MODAL 3: Swaps & Absences Modal

    this.dom.swapsModal = document.getElementById('swapsModal');

    this.dom.btnCloseSwapsModal = document.getElementById('btnCloseSwapsModal');

    this.dom.tabBtnMutualSwaps = document.getElementById('tabBtnMutualSwaps');

    this.dom.tabBtnSmartAbsences = document.getElementById('tabBtnSmartAbsences');

    this.dom.tabMutual = document.getElementById('tabMutual');

    this.dom.tabSmart = document.getElementById('tabSmart');

    this.dom.mutSwapDay1 = document.getElementById('mutSwapDay1');

    this.dom.mutSwapEngA = document.getElementById('mutSwapEngA');

    this.dom.mutSwapEngB = document.getElementById('mutSwapEngB');

    this.dom.mutSwapDay2 = document.getElementById('mutSwapDay2');

    this.dom.btnAddMutualSwap = document.getElementById('btnAddMutualSwap');

    this.dom.mutualSwapsList = document.getElementById('mutualSwapsList');

    this.dom.absReqEngineer = document.getElementById('absReqEngineer');

    this.dom.absReqDay = document.getElementById('absReqDay');

    this.dom.btnAddAbsenceRequest = document.getElementById('btnAddAbsenceRequest');

    this.dom.absenceRequestsList = document.getElementById('absenceRequestsList');



    // MODAL 4: Gemini AI Smart Roster Generator

    this.dom.aiModal = document.getElementById('aiModal');

    this.dom.btnCloseAiModal = document.getElementById('btnCloseAiModal');

    this.dom.aiModalPeriodLabel = document.getElementById('aiModalPeriodLabel');

    this.dom.aiActiveEngineersCount = document.getElementById('aiActiveEngineersCount');

    this.dom.aiProgressBox = document.getElementById('aiProgressBox');

    this.dom.aiProgressText = document.getElementById('aiProgressText');

    this.dom.aiScorecard = document.getElementById('aiScorecard');

    this.dom.aiScoreBadge = document.getElementById('aiScoreBadge');

    this.dom.aiNightCov = document.getElementById('aiNightCov');

    this.dom.aiFatigueViolations = document.getElementById('aiFatigueViolations');

    this.dom.aiEngineLabel = document.getElementById('aiEngineLabel');

    this.dom.aiArbitratedSwapsBox = document.getElementById('aiArbitratedSwapsBox');

    this.dom.aiArbitratedSwapsList = document.getElementById('aiArbitratedSwapsList');

    this.dom.btnOpenGeminiSettingsInline = document.getElementById('btnOpenGeminiSettingsInline');

    this.dom.btnRunAiGeneration = document.getElementById('btnRunAiGeneration');

    this.dom.btnApplyAiDraft = document.getElementById('btnApplyAiDraft');



    // MODAL 5: Shift Picker Popover

    this.dom.shiftPickerModal = document.getElementById('shiftPickerModal');

    this.dom.pickerSubHeader = document.getElementById('pickerSubHeader');

    this.dom.pickerLockIndicator = document.getElementById('pickerLockIndicator');

    this.dom.btnClosePicker = document.getElementById('btnClosePicker');

    this.dom.pickerLockCheckbox = document.getElementById('pickerLockCheckbox');

    this.dom.pickerSwapButtonsContainer = document.getElementById('pickerSwapButtonsContainer');



    // Gemini Settings Modal
    this.dom.geminiSettingsModal = document.getElementById('geminiSettingsModal');
    this.dom.btnCloseGeminiSettings = document.getElementById('btnCloseGeminiSettings');
    this.dom.geminiKeyPoolCountBadge = document.getElementById('geminiKeyPoolCountBadge');
    this.dom.geminiKeyListContainer = document.getElementById('geminiKeyListContainer');
    this.dom.geminiKeyListEmpty = document.getElementById('geminiKeyListEmpty');
    this.dom.geminiNewKeyInput = document.getElementById('geminiNewKeyInput');
    this.dom.btnAddGeminiKey = document.getElementById('btnAddGeminiKey');
    this.dom.btnTestGeminiKeys = document.getElementById('btnTestGeminiKeys');
    this.dom.geminiModelSelect = document.getElementById('geminiModelSelect');
    this.dom.btnSaveGeminiSettings = document.getElementById('btnSaveGeminiSettings');
    this.geminiPoolKeys = [];



    // Atlas Settings Modal

    this.dom.atlasConfigModal = document.getElementById('atlasConfigModal');

    this.dom.btnCloseAtlasConfig = document.getElementById('btnCloseAtlasConfig');

    this.dom.atlasUriInput = document.getElementById('atlasUriInput');

    this.dom.atlasEndpointInput = document.getElementById('atlasEndpointInput');

    this.dom.atlasApiKeyInput = document.getElementById('atlasApiKeyInput');

    this.dom.atlasClusterInput = document.getElementById('atlasClusterInput');

    this.dom.atlasDatabaseInput = document.getElementById('atlasDatabaseInput');

    this.dom.btnTestAtlasConn = document.getElementById('btnTestAtlasConn');

    this.dom.btnSaveAtlasConfig = document.getElementById('btnSaveAtlasConfig');

    this.dom.atlasTestFeedback = document.getElementById('atlasTestFeedback');



    // MODAL: Import Excel Modal

    this.dom.importModal = document.getElementById('importModal');

    this.dom.btnCloseImportModal = document.getElementById('btnCloseImportModal');

    this.dom.btnCancelImport = document.getElementById('btnCancelImport');

    this.dom.importTargetMonthInput = document.getElementById('importTargetMonthInput');

    this.dom.importTargetMonthSelect = document.getElementById('importTargetMonthSelect');

    this.dom.importModalPeriodLabel = document.getElementById('importModalPeriodLabel');

    this.dom.importActiveEngCount = document.getElementById('importActiveEngCount');

    this.dom.importEngineerInput = document.getElementById('importEngineerInput');

    this.dom.btnAddImportEngineer = document.getElementById('btnAddImportEngineer');

    this.dom.importEngineerSuggestions = document.getElementById('importEngineerSuggestions');

    this.dom.btnClearImportEngineerInput = document.getElementById('btnClearImportEngineerInput');

    this.dom.importEngineerTagsContainer = document.getElementById('importEngineerTagsContainer');

    this.dom.btnDownloadSampleTemplate = document.getElementById('btnDownloadSampleTemplate');

    this.dom.dropZone = document.getElementById('dropZone');

    this.dom.excelFileInput = document.getElementById('excelFileInput');

    this.dom.selectedFileInfo = document.getElementById('selectedFileInfo');

    this.dom.selectedFileName = document.getElementById('selectedFileName');

    this.dom.selectedFileSize = document.getElementById('selectedFileSize');

    this.dom.btnClearFile = document.getElementById('btnClearFile');

    this.dom.importPreviewBox = document.getElementById('importPreviewBox');

    this.dom.importSummaryBadge = document.getElementById('importSummaryBadge');

    this.dom.previewEngCount = document.getElementById('previewEngCount');

    this.dom.previewDaysCount = document.getElementById('previewDaysCount');

    this.dom.previewStatus = document.getElementById('previewStatus');

    this.dom.importWarningsBox = document.getElementById('importWarningsBox');

    this.dom.importWarningsList = document.getElementById('importWarningsList');

    this.dom.previewTableHead = document.getElementById('previewTableHead');

    this.dom.previewTableBody = document.getElementById('previewTableBody');

    this.dom.btnApplyImportedRoster = document.getElementById('btnApplyImportedRoster');



    // Toast

    this.dom.toast = document.getElementById('toast');

    this.dom.toastMsg = document.getElementById('toastMsg');

  }



  bindEvents() {

    // Search Filter

    this.dom.searchInput.addEventListener('input', (e) => {
      this.state.filterTerm = e.target.value.toLowerCase().trim();
      clearTimeout(this._searchDebounceTimer);
      this._searchDebounceTimer = setTimeout(() => {
        this.renderRoster();
      }, 60);
    });



    // Month / Year Selector & Navigation Arrows

    this.dom.monthSelect.addEventListener('change', () => this.handlePeriodChange());

    this.dom.btnPrevMonth?.addEventListener('click', () => this.navigateMonth(-1));

    this.dom.btnNextMonth?.addEventListener('click', () => this.navigateMonth(1));



    // Shift Visibility Filter Events

    this.dom.btnPresetAllShifts?.addEventListener('click', () => this.setShiftFilterPreset('ALL'));

    this.dom.btnPresetSwOffNs?.addEventListener('click', () => this.setShiftFilterPreset('SW_OFF_NS'));

    this.dom.btnPresetNsOnly?.addEventListener('click', () => this.setShiftFilterPreset('NS_ONLY'));

    this.dom.btnPresetOffOnly?.addEventListener('click', () => this.setShiftFilterPreset('OFF_ONLY'));

    this.dom.btnPresetSwOnly?.addEventListener('click', () => this.setShiftFilterPreset('SW_ONLY'));

    this.dom.btnResetShiftFilter?.addEventListener('click', () => this.setShiftFilterPreset('ALL'));



    if (this.dom.shiftFilterPillsContainer) {

      this.dom.shiftFilterPillsContainer.addEventListener('click', (e) => {

        const chipBtn = e.target.closest('.shift-filter-chip');

        if (chipBtn) {

          const category = chipBtn.dataset.shiftCat;

          if (category) {

            this.toggleShiftVisibility(category);

          }

        }

      });

    }



    // Top Action Buttons
    document.getElementById('btnToolbarUndo')?.addEventListener('click', () => this.undoRosterEdit());
    document.getElementById('btnToolbarRedo')?.addEventListener('click', () => this.redoRosterEdit());

    // Recommended Keyboard Shortcuts (Ctrl+Z Undo, Ctrl+Y / Ctrl+Shift+Z Redo, Ctrl+S Publish, Escape Close, Batch Keys)
    window.addEventListener('keydown', (e) => {
      const activeEl = document.activeElement;
      const tag = (activeEl?.tagName || '').toLowerCase();
      const isInput = tag === 'input' || tag === 'textarea' || tag === 'select' || activeEl?.isContentEditable;

      // Batch Shift Selection Keys (when cells are highlighted)
      if (this._selectedCellsMap && this._selectedCellsMap.size > 0 && !isInput) {
        if (e.key === 'Escape') {
          this.clearCellSelection();
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          this.applyBatchShift('');
          return;
        }
        const k = e.key.toUpperCase();
        if (k === 'O') {
          e.preventDefault();
          this.applyBatchShift('OFF');
          return;
        }
        if (k === 'F') {
          e.preventDefault();
          this.applyBatchShift('FS');
          return;
        }
        if (k === 'S' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          this.applyBatchShift('SS');
          return;
        }
        if (k === 'G') {
          e.preventDefault();
          this.applyBatchShift('G');
          return;
        }
        if (k === 'N') {
          e.preventDefault();
          this.applyBatchShift('NS');
          return;
        }
        if (k === 'L') {
          e.preventDefault();
          this.applyBatchShift('L');
          return;
        }
      }

      // Escape: Close active pickers / modals
      if (e.key === 'Escape') {
        if (this.dom.swapDataModal && !this.dom.swapDataModal.classList.contains('hidden')) {
          this.closeSwapDataModal();
          return;
        }
        if (this.dom.shiftPickerModal && !this.dom.shiftPickerModal.classList.contains('hidden')) {
          this.closePicker();
          return;
        }
        if (this.shiftGenerator && typeof this.shiftGenerator.closeModal === 'function') {
          const sgModal = document.getElementById('shiftGeneratorModal');
          if (sgModal && !sgModal.classList.contains('hidden')) {
            this.shiftGenerator.closeModal();
            return;
          }
        }
        if (this.dom.constraintsModal && !this.dom.constraintsModal.classList.contains('hidden')) {
          this.dom.constraintsModal.classList.add('hidden');
          return;
        }
      }

      // Ctrl+Z / Cmd+Z: Undo Roster Edit
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        if (isInput) return;
        e.preventDefault();
        this.undoRosterEdit();
        return;
      }

      // Ctrl+Y or Ctrl+Shift+Z / Cmd+Shift+Z: Redo Roster Edit
      if (((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) ||
          ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'z' || e.key === 'Z'))) {
        if (isInput) return;
        e.preventDefault();
        this.redoRosterEdit();
        return;
      }

      // Ctrl+S / Cmd+S: Quick Publish / Save Roster
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        if (typeof this.publishRosterToAtlas === 'function') {
          this.publishRosterToAtlas();
        }
        return;
      }
    });

    // Batch Shift Floating Bar Actions
    this.dom.btnCancelBatchSelection?.addEventListener('click', () => this.clearCellSelection());
    this.dom.batchShiftButtonsContainer?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-batch-code]');
      if (btn) {
        const code = btn.dataset.batchCode !== undefined ? btn.dataset.batchCode : '';
        this.applyBatchShift(code);
      }
    });

    // Global mouseup to release drag selection
    window.addEventListener('mouseup', () => this.handleGridMouseUp());

    // Click outside to deselect
    document.addEventListener('mousedown', (e) => {
      if (this._selectedCellsMap && this._selectedCellsMap.size > 0) {
        const isCell = e.target.closest('.cell-box');
        const isBar = e.target.closest('#batchShiftActionBar');
        if (!isCell && !isBar) {
          this.clearCellSelection();
        }
      }
    });

    if (this.dom.btnOpenConstraintsModal) {
      this.dom.btnOpenConstraintsModal.addEventListener('click', () => this.openConstraintsModal());
    }

    if (this.dom.btnQuickEditRules) {
      this.dom.btnQuickEditRules.addEventListener('click', () => this.openConstraintsModal());
    }

    if (this.dom.btnCloseConstraintsModal) {
      this.dom.btnCloseConstraintsModal.addEventListener('click', () => this.dom.constraintsModal.classList.add('hidden'));
    }

    if (this.dom.btnSaveConstraints) {
      this.dom.btnSaveConstraints.addEventListener('click', () => this.saveOperationalConstraints());
    }



    if (this.dom.btnOpenTeamModal) {
      this.dom.btnOpenTeamModal.addEventListener('click', () => this.openTeamModal());
    }

    this.dom.btnCloseTeamModal.addEventListener('click', () => {

      this.closeEngineerForm();

      this.dom.teamModal.classList.add('hidden');

    });

    this.dom.btnAddNewEngineer.addEventListener('click', () => {

      if (!this.dom.engineerFormContainer.classList.contains('hidden') && !this.state.editingEngineerId) {

        this.closeEngineerForm();

      } else {

        this.openEngineerForm();

      }

    });

    this.dom.btnCancelEngineerForm.addEventListener('click', () => this.closeEngineerForm());

    if (this.dom.btnCloseEngineerFormHeader) {

      this.dom.btnCloseEngineerFormHeader.addEventListener('click', () => this.closeEngineerForm());

    }

    if (this.dom.btnResetEngineerForm) {

      this.dom.btnResetEngineerForm.addEventListener('click', () => this.resetEngineerFormFields());

    }

    this.dom.btnSaveEngineerForm.addEventListener('click', () => this.handleSaveEngineer());

    if (this.dom.btnDeleteEngineerForm) {

      this.dom.btnDeleteEngineerForm.addEventListener('click', () => this.handleDeleteEngineer());

    }

    if (this.dom.teamTableBody) {

      this.dom.teamTableBody.addEventListener('click', (e) => {

        const editBtn = e.target.closest('[data-action="edit-engineer"]');

        if (editBtn) {

          e.preventDefault();

          e.stopPropagation();

          const target = editBtn.dataset.id || editBtn.dataset.name || editBtn.dataset.idx;

          this.openEngineerFormByIdOrIndex(target);

          return;

        }

        const retireBtn = e.target.closest('[data-action="retire-engineer"]');

        if (retireBtn) {

          e.preventDefault();

          e.stopPropagation();

          const target = retireBtn.dataset.id || retireBtn.dataset.name || retireBtn.dataset.idx;

          this.toggleRetireEngineer(target);

          return;

        }

      });

    }

    if (this.dom.formEngName && this.dom.formEngUsername) {

      this.dom.formEngName.addEventListener('input', () => {

        if (!this.state.editingEngineerId) {

          const emailVal = this.dom.formEngEmail ? this.dom.formEngEmail.value : '';

          this.dom.formEngUsername.value = this.getEngineerUsername({ name: this.dom.formEngName.value, email: emailVal });

        }

      });

    }

    if (this.dom.formEngEmail && this.dom.formEngUsername) {

      this.dom.formEngEmail.addEventListener('input', () => {

        const emailVal = this.dom.formEngEmail.value.trim();

        if (emailVal.includes('@')) {

          const domainPrefix = emailVal.split('@')[0].trim().toLowerCase();

          if (domainPrefix) this.dom.formEngUsername.value = domainPrefix;

        } else if (emailVal) {

          this.dom.formEngUsername.value = emailVal.toLowerCase();

        } else if (this.dom.formEngName) {

          this.dom.formEngUsername.value = this.getEngineerUsername({ name: this.dom.formEngName.value, email: emailVal });

        }

      });

    }


    if (this.dom.btnOpenSwapsModal) {
      this.dom.btnOpenSwapsModal.addEventListener('click', () => this.openSwapsModal());
    }

    if (this.dom.btnCloseSwapsModal) {
      this.dom.btnCloseSwapsModal.addEventListener('click', () => this.dom.swapsModal.classList.add('hidden'));
    }

    if (this.dom.tabBtnMutualSwaps) {
      this.dom.tabBtnMutualSwaps.addEventListener('click', () => this.switchSwapsTab('tabMutual'));
    }

    if (this.dom.tabBtnSmartAbsences) {
      this.dom.tabBtnSmartAbsences.addEventListener('click', () => this.switchSwapsTab('tabSmart'));
    }

    if (this.dom.btnAddMutualSwap) {
      this.dom.btnAddMutualSwap.addEventListener('click', () => this.handleAddMutualSwap());
    }

    if (this.dom.btnAddAbsenceRequest) {
      this.dom.btnAddAbsenceRequest.addEventListener('click', () => this.handleAddAbsenceRequest());
    }



    if (this.dom.btnOpenAiModal) {
      this.dom.btnOpenAiModal.addEventListener('click', () => this.openAiModal());
    }

    if (this.dom.btnCloseAiModal) {
      this.dom.btnCloseAiModal.addEventListener('click', () => this.dom.aiModal.classList.add('hidden'));
    }

    if (this.dom.btnRunAiGeneration) {
      this.dom.btnRunAiGeneration.addEventListener('click', () => this.runAiGeneration());
    }

    if (this.dom.btnApplyAiDraft) {
      this.dom.btnApplyAiDraft.addEventListener('click', () => this.applyAiDraft());
    }

    if (this.dom.btnOpenGeminiSettingsInline) {
      this.dom.btnOpenGeminiSettingsInline.addEventListener('click', () => this.openGeminiSettings());
    }



    // Export, Import & Publish

    this.dom.btnExportXlsx.addEventListener('click', () => this.openExportModal());

    if (this.dom.btnCloseExportModal) {

      this.dom.btnCloseExportModal.addEventListener('click', () => this.closeExportModal());

    }

    if (this.dom.btnCancelExportModal) {

      this.dom.btnCancelExportModal.addEventListener('click', () => this.closeExportModal());

    }

    if (this.dom.btnExportMonthGrid) {

      this.dom.btnExportMonthGrid.addEventListener('click', () => this.exportToMonthGrid());

    }

    if (this.dom.btnExportAppSheet) {

      this.dom.btnExportAppSheet.addEventListener('click', () => this.exportToAppSheet());

    }

    if (this.dom.btnExportMonthGridPng) {

      this.dom.btnExportMonthGridPng.addEventListener('click', () => this.exportToMonthGridPng());

    }

    if (this.dom.btnOpenImportModal) {

      this.dom.btnOpenImportModal.addEventListener('click', () => this.openImportModal());

    }

    if (this.dom.btnCloseImportModal) {

      this.dom.btnCloseImportModal.addEventListener('click', () => this.closeImportModal());

    }

    if (this.dom.btnCancelImport) {

      this.dom.btnCancelImport.addEventListener('click', () => this.closeImportModal());

    }

    if (this.dom.importTargetMonthInput) {

      this.dom.importTargetMonthInput.addEventListener('change', () => {

        if (this.dom.importTargetMonthSelect) {

          this.dom.importTargetMonthSelect.value = this.dom.importTargetMonthInput.value;

        }

        this.updateImportModalPeriodLabel();

      });

    }

    if (this.dom.importTargetMonthSelect) {

      this.dom.importTargetMonthSelect.addEventListener('change', () => {

        if (this.dom.importTargetMonthInput) {

          this.dom.importTargetMonthInput.value = this.dom.importTargetMonthSelect.value;

        }

        this.updateImportModalPeriodLabel();

      });

    }

    if (this.dom.btnAddImportEngineer) {

      this.dom.btnAddImportEngineer.addEventListener('click', () => this.handleAddImportEngineer());

    }

    if (this.dom.importEngineerInput) {

      this.dom.importEngineerInput.addEventListener('input', (e) => {

        const val = e.target.value;

        if (this.dom.btnClearImportEngineerInput) {

          this.dom.btnClearImportEngineerInput.classList.toggle('hidden', !val);

        }

        this.renderImportEngineerSuggestions(val);

      });



      this.dom.importEngineerInput.addEventListener('focus', (e) => {

        this.renderImportEngineerSuggestions(e.target.value);

      });



      this.dom.importEngineerInput.addEventListener('keydown', (e) => {

        if (e.key === 'Enter') {

          e.preventDefault();

          this.handleAddImportEngineer();

        } else if (e.key === 'Escape') {

          this.closeImportEngineerSuggestions();

        }

      });

    }



    if (this.dom.btnClearImportEngineerInput) {

      this.dom.btnClearImportEngineerInput.addEventListener('click', () => {

        if (this.dom.importEngineerInput) {

          this.dom.importEngineerInput.value = '';

          this.dom.importEngineerInput.focus();

        }

        this.dom.btnClearImportEngineerInput.classList.add('hidden');

        this.closeImportEngineerSuggestions();

      });

    }



    document.addEventListener('click', (e) => {

      if (this.dom.importEngineerSuggestions && !this.dom.importEngineerSuggestions.classList.contains('hidden')) {

        const isClickInside = this.dom.importEngineerInput?.contains(e.target) || 

                              this.dom.importEngineerSuggestions?.contains(e.target) ||

                              this.dom.btnAddImportEngineer?.contains(e.target);

        if (!isClickInside) {

          this.closeImportEngineerSuggestions();

        }

      }

    });

    if (this.dom.btnDownloadSampleTemplate) {

      this.dom.btnDownloadSampleTemplate.addEventListener('click', () => this.downloadSampleTemplate());

    }

    if (this.dom.dropZone && this.dom.excelFileInput) {

      this.dom.dropZone.addEventListener('click', () => this.dom.excelFileInput.click());

      this.dom.dropZone.addEventListener('dragover', (e) => {

        e.preventDefault();

        this.dom.dropZone.classList.add('border-blue-600', 'bg-blue-50/50');

      });

      this.dom.dropZone.addEventListener('dragleave', () => {

        this.dom.dropZone.classList.remove('border-blue-600', 'bg-blue-50/50');

      });

      this.dom.dropZone.addEventListener('drop', (e) => {

        e.preventDefault();

        this.dom.dropZone.classList.remove('border-blue-600', 'bg-blue-50/50');

        if (e.dataTransfer.files && e.dataTransfer.files[0]) {

          this.handleExcelFileSelected(e.dataTransfer.files[0]);

        }

      });

      this.dom.excelFileInput.addEventListener('change', (e) => {

        if (e.target.files && e.target.files[0]) {

          this.handleExcelFileSelected(e.target.files[0]);

        }

      });

    }

    if (this.dom.btnClearFile) {

      this.dom.btnClearFile.addEventListener('click', () => this.clearImportFile());

    }

    if (this.dom.btnApplyImportedRoster) {

      this.dom.btnApplyImportedRoster.addEventListener('click', () => this.applyImportedRoster());

    }



    if (this.dom.btnSaveAtlasDirect) {
      this.dom.btnSaveAtlasDirect.addEventListener('click', () => this.openPublishConfirmation());
    }

    if (this.dom.btnSaveDraftDirect) {
      this.dom.btnSaveDraftDirect.addEventListener('click', () => this.saveDraftToAtlas());
    }

    if (this.dom.btnToolbarClearGrid) {
      this.dom.btnToolbarClearGrid.addEventListener('click', () => this.openClearGridModal());
    }

    if (this.dom.btnCancelClearGrid) {
      this.dom.btnCancelClearGrid.addEventListener('click', () => {
        if (this.dom.clearGridConfirmModal) this.dom.clearGridConfirmModal.classList.add('hidden');
      });
    }

    if (this.dom.btnCancelClearGridX) {
      this.dom.btnCancelClearGridX.addEventListener('click', () => {
        if (this.dom.clearGridConfirmModal) this.dom.clearGridConfirmModal.classList.add('hidden');
      });
    }

    if (this.dom.btnConfirmClearGrid) {
      this.dom.btnConfirmClearGrid.addEventListener('click', () => {
        const selected = document.querySelector('input[name="clearGridMode"]:checked');
        const mode = selected ? selected.value : 'keep_locked';
        this.executeClearGrid(mode !== 'clear_all');
      });
    }

    if (this.dom.btnCancelPublishConfirm) {

      this.dom.btnCancelPublishConfirm.addEventListener('click', () => {

        if (this.dom.publishConfirmModal) this.dom.publishConfirmModal.classList.add('hidden');

      });

    }

    if (this.dom.btnExecutePublishConfirm) {

      this.dom.btnExecutePublishConfirm.addEventListener('click', () => {

        if (this.dom.publishConfirmModal) this.dom.publishConfirmModal.classList.add('hidden');

        this.saveAndPublishToAtlas();

      });

    }



    if (this.dom.btnOpenRecoveryModal) {

      this.dom.btnOpenRecoveryModal.addEventListener('click', () => this.openRecoveryModal());

    }

    if (this.dom.btnOpenSwapDataModal) {
      this.dom.btnOpenSwapDataModal.addEventListener('click', () => this.openSwapDataModal());
    }
    if (this.dom.btnCloseSwapDataModal) {
      this.dom.btnCloseSwapDataModal.addEventListener('click', () => this.closeSwapDataModal());
    }
    if (this.dom.btnCloseSwapDataFooter) {
      this.dom.btnCloseSwapDataFooter.addEventListener('click', () => this.closeSwapDataModal());
    }
    if (this.dom.swapDataModal) {
      this.dom.swapDataModal.addEventListener('click', (e) => {
        if (e.target === this.dom.swapDataModal) this.closeSwapDataModal();
      });
    }
    if (this.dom.btnSwapCarryAllPending) {
      this.dom.btnSwapCarryAllPending.addEventListener('click', () => this.carryForwardAllPendingSwaps());
    }
    if (this.dom.btnSwapModalPrevMonth) {
      this.dom.btnSwapModalPrevMonth.addEventListener('click', () => {
        const cur = this._swapModalPeriodKey || this._getCurrentPeriodKey();
        const prev = getPrevPeriodKey(cur);
        if (prev) this.switchSwapDataModalMonth(prev);
      });
    }
    if (this.dom.btnSwapModalNextMonth) {
      this.dom.btnSwapModalNextMonth.addEventListener('click', () => {
        const cur = this._swapModalPeriodKey || this._getCurrentPeriodKey();
        const next = getNextPeriodKey(cur);
        if (next) this.switchSwapDataModalMonth(next);
      });
    }
    if (this.dom.swapModalMonthSelect) {
      this.dom.swapModalMonthSelect.addEventListener('change', (e) => {
        const target = e.target && e.target.value ? e.target.value : '';
        if (target) this.switchSwapDataModalMonth(target);
      });
    }

    if (this.dom.btnCloseRecoveryModal) {

      this.dom.btnCloseRecoveryModal.addEventListener('click', () => {

        if (this.dom.recoveryModal) this.dom.recoveryModal.classList.add('hidden');

      });

    }

    if (this.dom.btnCloseRecoveryModalFooter) {
      this.dom.btnCloseRecoveryModalFooter.addEventListener('click', () => {
        if (this.dom.recoveryModal) this.dom.recoveryModal.classList.add('hidden');
      });
    }

    if (this.dom.btnBackToRecoveryList) {
      this.dom.btnBackToRecoveryList.addEventListener('click', () => this.showRecoveryListView());
    }

    if (this.dom.btnExportPreviewSnapshot) {
      this.dom.btnExportPreviewSnapshot.addEventListener('click', async () => {
        const ctx = this._activeRecoveryPreview;
        if (!ctx) return;
        await this.exportRecoverySnapshotToExcel(ctx.monthId, ctx.backupMeta, ctx.fullBackup, this.dom.btnExportPreviewSnapshot);
      });
    }

    if (this.dom.btnRestorePreviewSnapshot) {
      this.dom.btnRestorePreviewSnapshot.addEventListener('click', async () => {
        const ctx = this._activeRecoveryPreview;
        if (!ctx) return;
        await this.executeRestoreRecoverySnapshot(ctx.monthId, ctx.backupMeta.backup_id, ctx.formattedDate);
      });
    }

    if (this.dom.recoveryPreviewChangedOnlyToggle) {
      this.dom.recoveryPreviewChangedOnlyToggle.addEventListener('change', () => {
        const ctx = this._activeRecoveryPreview;
        if (!ctx) return;
        this.renderRecoveryPreviewDiff(ctx.monthId, ctx.backupMeta, ctx.fullBackup);
      });
    }

    // Live Server Diagnostics Modal Listeners
    if (this.dom.btnOpenLogsModal) {
      this.dom.btnOpenLogsModal.addEventListener('click', () => this.openLogsModal());
    }
    if (this.dom.btnCloseLogsModal) {
      this.dom.btnCloseLogsModal.addEventListener('click', () => this.closeLogsModal());
    }
    if (this.dom.btnCloseLogsModalFooter) {
      this.dom.btnCloseLogsModalFooter.addEventListener('click', () => this.closeLogsModal());
    }
    if (this.dom.btnRefreshLogs) {
      this.dom.btnRefreshLogs.addEventListener('click', () => this.refreshLogs(true));
    }
    if (this.dom.btnCopyLogs) {
      this.dom.btnCopyLogs.addEventListener('click', () => this.copyLogs());
    }
    if (this.dom.btnClearServerLogs) {
      this.dom.btnClearServerLogs.addEventListener('click', () => this.clearServerLogs());
    }
    if (this.dom.logsSearchInput) {
      this.dom.logsSearchInput.addEventListener('input', () => this.filterLogs());
    }

    if (this.dom.syncBadgeIndicator) {

      this.dom.syncBadgeIndicator.addEventListener('click', () => this.openAtlasConfig());

    }



    // Rule Audit Details

    this.dom.btnViewAuditDetails.addEventListener('click', () => this.openAuditDetailsModal());

    this.dom.btnCloseAuditDetails.addEventListener('click', () => this.dom.auditDetailsModal.classList.add('hidden'));

    this.dom.btnCloseAuditDetailsFooter.addEventListener('click', () => this.dom.auditDetailsModal.classList.add('hidden'));



    // Cell Shift Picker

    this.dom.btnClosePicker.addEventListener('click', () => this.closePicker());

    if (this.dom.shiftPickerModal) {
      this.dom.shiftPickerModal.addEventListener('click', (e) => {
        if (e.target === this.dom.shiftPickerModal) {
          this.closePicker();
        }
      });
    }
    this.bindShiftPickerGestures();

    document.querySelectorAll('.btn-picker').forEach(btn => {

      btn.addEventListener('click', () => {

        this.applyShiftToActiveCell(btn.dataset.code);

      });

    });

    this.dom.pickerLockCheckbox.addEventListener('change', (e) => {

      if (this.state.activeCell) {

        const { engIndex, dayIndex } = this.state.activeCell;

        const engName = this.state.gridRoster[engIndex].name;

        if (!this.state.lockedCells[engName]) this.state.lockedCells[engName] = {};

        this.state.lockedCells[engName][dayIndex + 1] = e.target.checked;

        this.saveLockedCells();

        this.renderRoster();

      }

    });



    // Gemini Settings Modal
    if (this.dom.geminiSettingsModal) {
      this.dom.geminiSettingsModal.addEventListener('click', (e) => {
        if (e.target === this.dom.geminiSettingsModal) {
          this.dom.geminiSettingsModal.classList.add('hidden');
        }
      });
    }
    if (this.dom.btnCloseGeminiSettings) {
      this.dom.btnCloseGeminiSettings.addEventListener('click', () => this.dom.geminiSettingsModal.classList.add('hidden'));
    }
    if (this.dom.btnAddGeminiKey) {
      this.dom.btnAddGeminiKey.addEventListener('click', () => this.addGeminiKeyToPool());
    }
    if (this.dom.btnTestGeminiKeys) {
      this.dom.btnTestGeminiKeys.addEventListener('click', () => this.testAllGeminiKeys());
    }
    if (this.dom.btnSaveGeminiSettings) {
      this.dom.btnSaveGeminiSettings.addEventListener('click', () => this.saveGeminiSettings());
    }



    // Atlas Settings Modal

    if (this.dom.btnCloseAtlasConfig) {

      this.dom.btnCloseAtlasConfig.addEventListener('click', () => this.dom.atlasConfigModal.classList.add('hidden'));

      this.dom.btnTestAtlasConn.addEventListener('click', () => this.testAtlasConnection());

      this.dom.btnSaveAtlasConfig.addEventListener('click', () => this.saveAtlasConfig());

    }

  }



  showToast(msg) {

    if (!this.dom.toast) return;

    this.dom.toastMsg.textContent = msg;

    this.dom.toast.style.opacity = '1';

    setTimeout(() => {

      this.dom.toast.style.opacity = '0';

    }, 2800);

  }



  setupAtlasSyncBadge() {

    this.atlasService.onStatusChange((status) => {

      const badge = this.dom.syncBadgeIndicator;

      const text = this.dom.syncBadgeText;

      const dot = badge.querySelector('span');



      if (status === 'synced') {

        badge.className = 'inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 cursor-pointer shadow-xs';

        text.textContent = 'Synced to Database';

        dot.className = 'w-2 h-2 rounded-full bg-emerald-600 inline-block shadow-sm';

      } else if (status === 'unsaved') {

        badge.className = 'inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 cursor-pointer shadow-xs';

        text.textContent = 'Unsaved Changes';

        dot.className = 'w-2 h-2 rounded-full bg-amber-600 inline-block animate-pulse';

      } else if (status === 'draft') {

        badge.className = 'inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-300 cursor-pointer shadow-xs';

        text.textContent = 'Gemini Draft Generated';

        dot.className = 'w-2 h-2 rounded-full bg-purple-600 inline-block animate-pulse';

      } else {

        badge.className = 'inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 cursor-pointer';

        text.textContent = 'Local Storage';

        dot.className = 'w-2 h-2 rounded-full bg-slate-500 inline-block';

      }

    });

  }



  updateTeamBadge() {

    const activeCount = this.state.engineersList.filter(e => e.status !== 'Resigned').length;

    if (this.dom.activeTeamBadge) {

      this.dom.activeTeamBadge.textContent = activeCount;

    }

  }



  _resolveConstraintThreshold(value, fallback) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }

  updateActiveRulesBanner() {

    const c = this.state.constraints;

    if (this.dom.ruleNightText) this.dom.ruleNightText.textContent = `${c.nightHeadcount}/night`;

    if (this.dom.ruleFsText) this.dom.ruleFsText.textContent = `≥${this._resolveConstraintThreshold(c.fsMin, 1)}`;

    if (this.dom.ruleSsText) this.dom.ruleSsText.textContent = `≥${this._resolveConstraintThreshold(c.ssMin, 1)}`;

    if (this.dom.ruleRestText) this.dom.ruleRestText.textContent = c.postNightRestDays === 2 ? '48h (2d)' : '24h (1d)';

    

    if (this.dom.ruleDirectivesSnippet) {

      if (c.customDirectives && c.customDirectives.trim()) {

        const snippet = c.customDirectives.trim();

        this.dom.ruleDirectivesSnippet.textContent = `• Directives: "${snippet.length > 40 ? snippet.substring(0, 40) + '...' : snippet}"`;

      } else {

        this.dom.ruleDirectivesSnippet.textContent = '';

      }

    }



    const minDay = this._resolveConstraintThreshold(c.daytimeOverlapMin, 3);

    if (this.dom.footerTargetDay) this.dom.footerTargetDay.textContent = `Day Target: ≥${minDay}`;

    if (this.dom.footerTargetNs) this.dom.footerTargetNs.textContent = `Target: ${c.nightHeadcount}`;

  }



  _normalizeRosterRow(e, targetTotalDays = this.state.totalDays, fallbackBlank = false) {
    let shifts = e.shifts;
    if (!fallbackBlank && shifts && !Array.isArray(shifts) && typeof shifts === 'object') {
      shifts = shiftsMapToArray(shifts, targetTotalDays);
    }
    const defEng = this.findLiveEngineerMatch(e) || {};
    const resolvedUsername = String(defEng.username || e.username || '').trim().toLowerCase();
    const resolvedName = defEng.name || e.name || resolvedUsername;
    return {
      username: resolvedUsername,
      name: resolvedName,
      shifts: fallbackBlank ? new Array(targetTotalDays).fill('') : (Array.isArray(shifts) ? [...shifts] : []),
      status: e.status || defEng.status || 'Active',
      role: e.role || defEng.role || 'engineer',
      default_weekly_offs: defEng.default_weekly_offs || e.default_weekly_offs || ['Saturday', 'Sunday']
    };
  }

  _dedupeRosterRowsByUsername(rows) {
    const countNonEmpty = (r) => Array.isArray(r.shifts) ? r.shifts.filter(s => s && String(s).trim() !== '').length : 0;
    const result = [];
    const indexByKey = new Map();
    rows.forEach(r => {
      const u = String(r.username || '').trim().toLowerCase();
      const n = String(r.name || '').trim().toLowerCase();
      const key = u ? `u:${u}` : (n ? `n:${n}` : '');
      if (!key) {
        result.push(r);
        return;
      }
      if (!indexByKey.has(key)) {
        indexByKey.set(key, result.length);
        result.push(r);
      } else {
        const idx = indexByKey.get(key);
        if (countNonEmpty(r) > countNonEmpty(result[idx])) {
          result[idx] = r;
        }
      }
    });
    return result;
  }

  async loadGridRosterForPeriod(year, month) {

    this.state.currentYear = year;

    this.state.currentMonth = month;

    this.state.totalDays = new Date(year, month, 0).getDate();



    const monthKey = `${year}-${String(month).padStart(2, '0')}`;

    const cacheKey = `${STORAGE_KEYS.GRID_ROSTER_PREFIX}${year}_${String(month).padStart(2, '0')}`;

    let loaded = null;



    const normalizeRosterRow = (e, fallbackBlank = false) => this._normalizeRosterRow(e, this.state.totalDays, fallbackBlank);
    const dedupeByUsername = (rows) => this._dedupeRosterRowsByUsername(rows);

    // 1. Attempt to fetch remote shifts from MongoDB Atlas via /api/roster/<selectedMonth>

    try {

      const remoteDoc = await this.atlasService.getRoster(monthKey);

      if (remoteDoc && remoteDoc.engineers && remoteDoc.engineers.length >= 5) {

        const remoteEngineers = dedupeByUsername(remoteDoc.engineers.map(e => normalizeRosterRow(e, false)));

        let filteredRemote = this.filterGridEngineersForPeriod(remoteEngineers, year, month);
        this.state.gridRoster = this.sortGridRosterByWeekOffs(filteredRemote);
        this.state.currentRosterStatus = String(remoteDoc.status || 'published').trim().toLowerCase();
        if (typeof this.updateRosterStatusBadge === 'function') this.updateRosterStatusBadge();
        this.saveCurrentGridRoster();
        this.atlasService.notifyStatusChange(this.state.currentRosterStatus === 'draft' ? 'draft' : 'synced');
        return;
      }
    } catch (err) {
      console.warn(`[Atlas] Remote fetch for ${monthKey} failed, falling back to local storage:`, err);
    }

    // 2. Fallback to LocalStorage (ONLY IF genuinely imported, generated, or edited by user)
    const isImportedOrGenerated = this.isMonthImportedOrGenerated(monthKey);
    if (typeof localStorage !== 'undefined' && isImportedOrGenerated) {
      const stored = localStorage.getItem(cacheKey);
      if (stored) {
        try { loaded = JSON.parse(stored); } catch (e) { console.error('Cache parse error', e); }
      }
    }

    // Verify loaded actually contains valid shift assignments (not all empty strings)
    const hasValidShifts = loaded && Array.isArray(loaded) && loaded.length >= 5 &&
      loaded.some(eng => Array.isArray(eng.shifts) && eng.shifts.some(s => s && String(s).trim() !== ''));

    if (hasValidShifts) {
      const normalizedLoaded = dedupeByUsername(loaded.map(e => normalizeRosterRow(e, false)));
      this.state.gridRoster = this.sortGridRosterByWeekOffs(
        this.filterGridEngineersForPeriod(normalizedLoaded, year, month)
      );
      this.atlasService.notifyStatusChange('draft');
      return;
    }



    // 3. Direct relative fetch fallback (e.g., when served via local server or reverse proxy)

    if (typeof fetch !== 'undefined' && typeof window !== 'undefined' && window.location) {

      try {

        const directRes = await fetch(`/api/roster/${monthKey}`, { headers: { 'Accept': 'application/json' } });

        if (directRes.ok) {

          const directData = await directRes.json();

          const doc = directData.document || directData.data || directData;

          if (doc && doc.engineers && doc.engineers.length >= 5) {

            const remoteEngineers = dedupeByUsername(doc.engineers.map(e => normalizeRosterRow(e, false)));

            const filteredDirect = this.filterGridEngineersForPeriod(remoteEngineers, year, month);
            this.state.gridRoster = this.sortGridRosterByWeekOffs(filteredDirect);

            this.saveCurrentGridRoster();

            this.atlasService.notifyStatusChange('synced');

            return;

          }

        }

      } catch (eDirect) {

        console.warn('Direct relative fallback fetch failed:', eDirect);

      }

    }





    // Future / ungenerated months: blank roster with active engineers (no mock data!)

    const activeEngineers = this.state.engineersList.filter(e => e.status !== 'Resigned' && e.role !== 'admin' && e.role !== 'manager');

    this.state.gridRoster = this.sortGridRosterByWeekOffs(
      dedupeByUsername(activeEngineers.map(eng => normalizeRosterRow(eng, true)))
    );

    this.atlasService.notifyStatusChange('local');

  }



  saveCurrentGridRoster() {

    const monthKey = `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;

    const cacheKey = `${STORAGE_KEYS.GRID_ROSTER_PREFIX}${this.state.currentYear}_${String(this.state.currentMonth).padStart(2, '0')}`;

    this.markMonthAsImportedOrGenerated(monthKey);

    if (typeof localStorage !== 'undefined') {

      localStorage.setItem(cacheKey, JSON.stringify(this.state.gridRoster));

    }

  }



  // --- Shift Visibility & Selective View Filtering ---

  isShiftVisible(shiftCode) {

    if (!shiftCode) return true;

    if (!this.state.visibleShifts) return true;

    const clean = String(shiftCode).trim().toUpperCase();

    if (clean.startsWith('SW')) {

      return this.state.visibleShifts.has('SW');

    }

    const standardCategories = ['OFF', 'NS', 'FS', 'FG', 'G', 'SG', 'SS', 'L'];

    if (standardCategories.includes(clean)) {

      return this.state.visibleShifts.has(clean);

    }

    return this.state.visibleShifts.has('OTHER');

  }



  isShiftFilterActive() {

    const allCategories = ['SW', 'OFF', 'NS', 'FS', 'FG', 'G', 'SG', 'SS', 'L'];

    if (!this.state.visibleShifts) return false;

    return allCategories.some(cat => !this.state.visibleShifts.has(cat));

  }



  setShiftFilterPreset(presetName) {

    const all = ['SW', 'OFF', 'NS', 'FS', 'FG', 'G', 'SG', 'SS', 'L', 'OTHER'];

    if (presetName === 'ALL') {

      this.state.visibleShifts = new Set(all);

    } else if (presetName === 'SW_OFF_NS') {

      // Focus View: Swaps (SW*), Weekly Offs (OFF), Night Shifts (NS), and Leaves (L)

      this.state.visibleShifts = new Set(['SW', 'OFF', 'NS', 'L']);

    } else if (presetName === 'NS_ONLY') {

      this.state.visibleShifts = new Set(['NS']);

    } else if (presetName === 'OFF_ONLY') {

      this.state.visibleShifts = new Set(['OFF']);

    } else if (presetName === 'SW_ONLY') {

      this.state.visibleShifts = new Set(['SW']);

    }

    this.updateShiftFilterUI();

    this.renderRoster();

  }



  toggleShiftVisibility(category) {

    if (!this.state.visibleShifts) {

      this.state.visibleShifts = new Set(['SW', 'OFF', 'NS', 'FS', 'FG', 'G', 'SG', 'SS', 'L', 'OTHER']);

    }

    if (this.state.visibleShifts.has(category)) {

      this.state.visibleShifts.delete(category);

    } else {

      this.state.visibleShifts.add(category);

    }

    this.updateShiftFilterUI();

    this.renderRoster();

  }



  updateShiftFilterUI() {

    if (!this.dom.shiftFilterToolbar) return;



    const visible = this.state.visibleShifts || new Set();

    const isFiltered = this.isShiftFilterActive();



    // 1. Update Preset Buttons styling

    const presets = [
      { id: 'btnPresetAllShifts', active: !isFiltered },
      { id: 'btnPresetSwOffNs', active: visible.has('SW') && visible.has('OFF') && visible.has('NS') && visible.has('L') && !visible.has('FS') && !visible.has('FG') && !visible.has('G') && !visible.has('SG') && !visible.has('SS') }
    ];



    presets.forEach(p => {

      const btn = this.dom[p.id];

      if (btn) {

        if (p.active) {

          btn.className = 'px-2.5 py-1 rounded-md text-xs font-black transition cursor-pointer bg-indigo-600 text-white shadow-2xs';

        } else {

          btn.className = 'px-2.5 py-1 rounded-md text-xs font-extrabold transition cursor-pointer text-slate-700 hover:text-indigo-700 hover:bg-slate-100';

        }

      }

    });



    // 2. Update Individual Chips

    if (this.dom.shiftFilterPillsContainer) {

      const chips = this.dom.shiftFilterPillsContainer.querySelectorAll('.shift-filter-chip');

      chips.forEach(chip => {

        const cat = chip.dataset.shiftCat;

        const checkEl = chip.querySelector('.chip-check');

        const isCatVisible = visible.has(cat);



        if (isCatVisible) {

          chip.classList.add('active');

          chip.style.backgroundColor = chip.dataset.bg;

          chip.style.color = chip.dataset.text;

          chip.style.borderColor = chip.dataset.border;

          chip.style.borderStyle = 'solid';

          chip.style.opacity = '1';

          chip.style.textDecoration = 'none';

          if (checkEl) checkEl.textContent = '✓';

        } else {

          chip.classList.remove('active');

          chip.style.backgroundColor = '#f1f5f9';

          chip.style.color = '#94a3b8';

          chip.style.borderColor = '#cbd5e1';

          chip.style.borderStyle = 'dashed';

          chip.style.opacity = '0.55';

          chip.style.textDecoration = 'line-through';

          if (checkEl) checkEl.textContent = '✕';

        }

      });

    }



    // 3. Update Badge and Reset Button

    if (this.dom.shiftFilterActiveBadge) {

      if (isFiltered) {

        this.dom.shiftFilterActiveBadge.classList.remove('hidden');

        const hiddenCount = 9 - Array.from(visible).filter(c => ['SW', 'OFF', 'NS', 'FS', 'FG', 'G', 'SG', 'SS', 'L'].includes(c)).length;

        if (this.dom.shiftFilterActiveText) {

          this.dom.shiftFilterActiveText.textContent = `${hiddenCount} Shift Type${hiddenCount > 1 ? 's' : ''} Hidden`;

        }

      } else {

        this.dom.shiftFilterActiveBadge.classList.add('hidden');

      }

    }



    if (this.dom.btnResetShiftFilter) {

      if (isFiltered) {

        this.dom.btnResetShiftFilter.classList.remove('hidden');

      } else {

        this.dom.btnResetShiftFilter.classList.add('hidden');

      }

    }

  }



  // --- Sticky Dual Headers ---

  renderHeaders() {

    const datesContainer = this.dom.headerDatesRow;

    const daysContainer = this.dom.headerDaysRow;

    datesContainer.innerHTML = '';

    daysContainer.innerHTML = '';



    const year = this.state.currentYear;

    const month = this.state.currentMonth;

    const totalDays = this.state.totalDays;



    // Dynamically adjust header and footer container colspan to match totalDays (28/29/30/31)

    if (this.dom.headerDatesColTh) this.dom.headerDatesColTh.colSpan = totalDays;

    if (this.dom.headerDaysColTh) this.dom.headerDaysColTh.colSpan = totalDays;

    if (this.dom.footerDayColTd) this.dom.footerDayColTd.colSpan = totalDays;

    if (this.dom.footerNightColTd) this.dom.footerNightColTd.colSpan = totalDays;



    const dayShortNames = ['SUN', 'MON', 'TUES', 'WED', 'THU', 'FRI', 'SAT'];
    const activePeriodKey = `${year}-${String(month).padStart(2, '0')}`;

    if (this.dom.activeMonthDisplay) {
      this.dom.activeMonthDisplay.textContent = monthLabel(activePeriodKey, 'upper');
    }

    if (this.dom.periodLabelCell) {
      this.dom.periodLabelCell.textContent = monthLabel(activePeriodKey, 'code');
    }

    const activeAuthUser = (window.authService && window.authService.getCurrentUser()) || (this.state && this.state.currentUser) || null;
    const isAdmin = Boolean(activeAuthUser && (activeAuthUser.role === 'admin' || activeAuthUser.role === 'administrator' || activeAuthUser.username === 'admin'));
    const thOff = document.getElementById('thOffStats');
    if (thOff) {
      if (isAdmin) {
        thOff.className = 'off-stats-col-admin bg-slate-200 text-amber-950 border-l border-slate-300 text-xs font-black text-center';
        thOff.innerHTML = `
          <div class="flex items-center justify-center gap-1">
            <span>OFF</span>
            <button type="button" id="btnInspectMonthOffs" class="text-slate-500 hover:text-amber-800 dark:hover:text-amber-300 transition cursor-pointer p-0.5 rounded hover:bg-slate-300/50" title="Inspect Monthly Default Weekly Offs distribution for this calendar month">
              <i class="ph ph-eye text-[12px] font-bold"></i>
            </button>
          </div>
          <span class="text-[9px] text-slate-500 block font-bold leading-none mt-0.5">(TOT | SEG)</span>
        `;
        thOff.title = 'Total Off Days & Segregated Breakdown (Weekly Offs / Approved Leaves / Swap Offs) - Click Eye to inspect calendar distribution';
        const btnInspect = thOff.querySelector('#btnInspectMonthOffs');
        if (btnInspect) {
          btnInspect.onclick = (e) => {
            e.stopPropagation();
            this.openMonthlyOffsAuditModal();
          };
        }
      } else {
        thOff.className = 'cell-box bg-slate-200 text-amber-950 border-l border-slate-300 text-xs font-black';
        thOff.textContent = 'OFF';
        thOff.title = 'Total Rest Days';
      }
    }



    for (let day = 1; day <= totalDays; day++) {

      const dow = new Date(year, month - 1, day).getDay();

      const dayOfWeek = dayShortNames[dow];



      const isWeekend = (dayOfWeek === 'SAT' || dayOfWeek === 'SUN');



      // Top Date Box (1 to 31)

      const dateBox = document.createElement('div');

      dateBox.className = `cell-box flex items-center justify-center border-r border-slate-300 text-sm font-black ${

        isWeekend ? 'bg-red-50 text-red-700 font-black' : 'bg-slate-100 text-slate-900 font-black'

      }`;

      dateBox.textContent = day;

      dateBox.dataset.day = day;

      datesContainer.appendChild(dateBox);



      // Sub Day-of-week Box

      const dayBox = document.createElement('div');

      dayBox.className = `cell-box flex items-center justify-center border-r border-slate-300 text-[11px] font-black tracking-tight ${

        isWeekend ? 'bg-red-600 text-white font-black' : 'bg-slate-200 text-slate-800 font-black'

      }`;

      dayBox.textContent = dayOfWeek;

      dayBox.dataset.day = day;

      daysContainer.appendChild(dayBox);

    }

  }

  // --- Monthly Default Weekly Offs Inspector Modal (Admin Only) ---
  openMonthlyOffsAuditModal() {
    const modal = document.getElementById('monthlyOffsAuditModal');
    if (!modal) return;

    const year = this.state.currentYear;
    const month = this.state.currentMonth;
    const totalDays = this.state.totalDays;

    const badge = document.getElementById('auditModalMonthBadge');
    if (badge) {
      const monthNames = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
      badge.textContent = `${monthNames[month - 1] || ''} ${year}`;
    }

    // 1. Calculate calendar day distribution (how many of each weekday appear)
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (let d = 1; d <= totalDays; d++) {
      const dow = new Date(year, month - 1, d).getDay();
      counts[dow]++;
    }

    const fiveDayNames = [];
    const fourDayNames = [];
    dayNames.forEach((name, idx) => {
      if (counts[idx] >= 5) fiveDayNames.push(`${counts[idx]}x ${name}s`);
      else fourDayNames.push(`${counts[idx]}x ${name}s`);
    });

    const summaryBar = document.getElementById('auditModalCalendarSummary');
    if (summaryBar) {
      summaryBar.innerHTML = `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span class="font-extrabold text-amber-700 dark:text-amber-400">📅 Calendar Month Geometry (${totalDays} Days):</span>
            <div class="mt-1 text-slate-700 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-1">
              <span class="font-bold text-emerald-700 dark:text-emerald-400">5-occurrence days: ${fiveDayNames.join(', ') || 'None'}</span>
              <span class="text-slate-500">|</span>
              <span class="text-slate-600 dark:text-slate-400">4-occurrence days: ${fourDayNames.join(', ')}</span>
            </div>
          </div>
          <div class="text-[11px] font-mono text-slate-500 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0 font-bold">
            Expected: 8–10 Days (Apprentice: 6 Days [Alt] / 8–10 Days [Fixed 2d])
          </div>
        </div>
      `;
    }

    // 2. Build rows for active engineers in the grid
    const tbody = document.getElementById('auditModalTableBody');
    if (tbody) {
      const periodKey = `${year}-${String(month).padStart(2, '0')}`;
      const cachedCarry = this._getCachedSwapCarry ? this._getCachedSwapCarry(periodKey) : { carried_in: [], carried_out: [] };
      const swapLedger = computeMonthSwapLedger({
        year,
        month,
        totalDays,
        gridRoster: this.state.gridRoster || [],
        engineersList: this.state.engineersList || [],
        lockedCells: this.state.lockedCells || {},
        carriedIn: cachedCarry.carried_in || [],
        carriedOut: cachedCarry.carried_out || []
      });
      const activeRows = (this.state.gridRoster || []).filter(e => !this.isLeadershipAccount(e));
      const sortedRows = this.sortGridRosterByWeekOffs(activeRows);

      tbody.innerHTML = sortedRows.map(eng => {
        const {
          offs,
          expectedOffs,
          details,
          isApprAlt,
          isApprFixed
        } = this._computeExpectedMonthlyOffs(eng, year, month, totalDays);

        const carryInCredit = getFulfilledCarryInCredit(swapLedger, eng);
        const adjustedExpected = expectedOffs + carryInCredit;

        // Actual counts from shifts
        const shifts = eng.shifts || [];
        let actualOff = 0;
        let actualL = 0;
        let actualSw = 0;
        shifts.forEach(s => {
          const sc = String(s || '').trim().toUpperCase();
          if (sc === 'OFF') actualOff++;
          else if (sc === 'L') actualL++;
          else if (sc.startsWith('SW')) actualSw++;
        });
        const actualWeeklyAndSwap = actualOff + actualSw;
        const isDeviated = expectedOffs > 0 && actualWeeklyAndSwap !== adjustedExpected;
        const totalNonWork = actualOff + actualL + actualSw;
        const expectedTitle = carryInCredit > 0
          ? `Base ${expectedOffs} + ${carryInCredit} carried-in swap fulfilled = ${adjustedExpected}`
          : `Calendar baseline: ${expectedOffs} OFF`;
        const carryNote = carryInCredit > 0
          ? `<span class="ml-1 text-[9px] font-black text-indigo-600 dark:text-indigo-400" title="${escapeHtml(expectedTitle)}">(+${carryInCredit} In)</span>`
          : '';
        const starNote = isDeviated
          ? `<span class="text-rose-600 dark:text-rose-400 font-black ml-0.5" title="OFF + SW (${actualWeeklyAndSwap}) deviates from expected (${adjustedExpected})">*</span>`
          : '';

        const roleBadge = isApprAlt
          ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-extrabold uppercase">Apprentice (Alt)</span>'
          : isApprFixed
          ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 dark:text-blue-300 font-extrabold uppercase">Apprentice (Fixed 2d)</span>'
          : '';

        return `
          <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
            <td class="py-2.5 px-3">
              <div class="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                ${eng.name}
                ${roleBadge}
              </div>
            </td>
            <td class="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-300">
              ${offs.join(', ') || 'None'}
            </td>
            <td class="py-2.5 px-3 text-center text-slate-500 dark:text-slate-400 font-mono text-[11px]">
              ${details.join(' + ') || '0'}
            </td>
            <td class="py-2.5 px-3 text-center">
              <span class="px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-black text-xs border border-indigo-200 dark:border-indigo-800/50" title="${escapeHtml(expectedTitle)}">
                ${expectedOffs} OFF${carryNote}
              </span>
            </td>
            <td class="py-2.5 px-3 text-center font-bold text-yellow-700 dark:text-yellow-400">
              ${actualOff}
            </td>
            <td class="py-2.5 px-3 text-center font-bold text-rose-600 dark:text-rose-400">
              ${actualL}
            </td>
            <td class="py-2.5 px-3 text-center font-bold text-purple-600 dark:text-purple-400">
              ${actualSw}
            </td>
            <td class="py-2.5 px-3 text-center">
              <span class="font-black text-xs px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200" title="${escapeHtml(expectedTitle)}">
                ${totalNonWork} Days${starNote}
              </span>
            </td>
          </tr>
        `;
      }).join('');
    }

    modal.classList.remove('hidden');

    // Close handlers
    const closeBtn = document.getElementById('btnCloseMonthlyOffsAuditModal');
    const dismissBtn = document.getElementById('btnDismissMonthlyOffsAuditModal');
    const closeFn = () => modal.classList.add('hidden');
    if (closeBtn) closeBtn.onclick = closeFn;
    if (dismissBtn) dismissBtn.onclick = closeFn;
    modal.onclick = (e) => {
      if (e.target === modal) closeFn();
    };
  }

  // --- Master Roster Matrix Rendering ---

  renderRoster({ preserveScroll = true, animate = false } = {}) {

    const tbody = this.dom.rosterTableBody;
    if (!tbody) return;

    const tableContainer = tbody.closest('.nm-table-container');
    const prevWinX = preserveScroll ? (window.scrollX || 0) : 0;
    const prevWinY = preserveScroll ? (window.scrollY || 0) : 0;
    const prevScrollLeft = (preserveScroll && tableContainer) ? tableContainer.scrollLeft : 0;
    const prevScrollTop = (preserveScroll && tableContainer) ? tableContainer.scrollTop : 0;

    setBusy(tbody, false);
    const fragment = document.createDocumentFragment();



    // Filter out Admin, Manager, and Resigned accounts for the active period
    this.state.gridRoster = this.filterGridEngineersForPeriod(
      this.state.gridRoster,
      this.state.currentYear,
      this.state.currentMonth
    );
    this.state.gridRoster.forEach(eng => {
      if (!eng.role) eng.role = this.getEngineerRole(eng);
    });
    this.state.gridRoster = this.sortGridRosterByWeekOffs(this.state.gridRoster);



    const filtered = this.state.gridRoster.filter(eng =>

      eng.name.toLowerCase().includes(this.state.filterTerm)

    );



    this.dom.engineerCountLabel.textContent = filtered.length;

    const activeAuthUser = (window.authService && window.authService.getCurrentUser()) || (this.state && this.state.currentUser) || null;
    const isAdmin = Boolean(activeAuthUser && (activeAuthUser.role === 'admin' || activeAuthUser.role === 'administrator' || activeAuthUser.username === 'admin'));

    // Compute swap ledger once per render to credit fulfilled carried-in swaps in OFF * validation
    let rosterSwapLedger = null;
    if (isAdmin && this._getCachedSwapCarry) {
      const activePeriodKey = `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
      const cachedCarry = this._getCachedSwapCarry(activePeriodKey);
      rosterSwapLedger = computeMonthSwapLedger({
        year: this.state.currentYear,
        month: this.state.currentMonth,
        totalDays: this.state.totalDays,
        gridRoster: this.state.gridRoster || [],
        engineersList: this.state.engineersList || [],
        lockedCells: this.state.lockedCells || {},
        carriedIn: cachedCarry.carried_in || [],
        carriedOut: cachedCarry.carried_out || []
      });
    }

    filtered.forEach((eng) => {

      const actualIndex = this.state.gridRoster.findIndex(e => e.name === eng.name);

      const tr = document.createElement('tr');

      tr.className = 'hover:bg-slate-50/70 transition-colors';



      // 1. Sticky Engineer Name Column (true table-cell to eliminate vertical row gaps!)

      const nameTd = document.createElement('td');

      nameTd.className = 'name-col sticky left-0 z-20 border-r border-b border-slate-300 px-2 sm:px-3 py-0 h-[42px] align-middle text-left font-bold tracking-wide text-xs sm:text-sm nm-table-sticky-col';

      const hasDirectory = Array.isArray(this.state.engineersList) && this.state.engineersList.length > 0;
      const matchedDef = this.findLiveEngineerMatch(eng);
      const isUnmatchedLegacyRow = hasDirectory && !matchedDef;
      const properRowName = toProperCase(eng.name);
      const firstName = properRowName.trim().split(/\s+/)[0] || properRowName;

      const rawOffs = (matchedDef && Array.isArray(matchedDef.default_weekly_offs) && matchedDef.default_weekly_offs.length > 0)
        ? matchedDef.default_weekly_offs
        : (Array.isArray(eng.default_weekly_offs) ? eng.default_weekly_offs : []);
      const cleanOffs = rawOffs.map(d => String(d || '').trim()).filter(Boolean);
      const offShortList = cleanOffs.map(d => {
        const s = d.slice(0, 3);
        return s ? (s[0].toUpperCase() + s.slice(1).toLowerCase()) : '';
      }).filter(Boolean);
      const offLabelDesktop = offShortList.join(' · ');
      const offLabelMobile = offShortList.join('·');
      const offTitle = cleanOffs.length > 0 ? `Default Off: ${cleanOffs.join(', ')}` : 'No default weekly off set';

      nameTd.innerHTML = `
        <div class="flex items-center justify-between gap-1 w-full h-[42px] overflow-hidden">
          <div class="flex flex-col justify-center min-w-0 flex-1 leading-tight">
            <span class="truncate font-bold ${isUnmatchedLegacyRow ? 'text-amber-700' : 'text-slate-900 dark:text-slate-100'} text-xs sm:text-sm leading-tight" title="${escapeHtml(properRowName)}"><span class="sm:hidden">${escapeHtml(firstName)}</span><span class="hidden sm:inline">${escapeHtml(properRowName)}</span></span>
            ${offShortList.length > 0 ? `<span class="truncate font-mono text-[9px] sm:text-[10px] font-semibold tracking-tight text-slate-500 dark:text-slate-400 leading-none mt-0.5" title="${escapeHtml(offTitle)}"><span class="sm:hidden">${escapeHtml(offLabelMobile)}</span><span class="hidden sm:inline">${escapeHtml(offLabelDesktop)}</span></span>` : ''}
          </div>
          <span class="flex items-center gap-1 shrink-0">
            ${isAdmin && isUnmatchedLegacyRow ? `<button type="button" data-link-legacy="${escapeHtml(properRowName)}" class="px-1.5 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 text-[10px] font-bold leading-none transition-colors" title="Link this legacy row to a live @username">Link</button>` : ''}
            <span class="hidden sm:inline text-[11px] text-slate-400 font-mono font-semibold">#${actualIndex + 1}</span>
          </span>
        </div>
      `;
      const linkBtn = nameTd.querySelector('[data-link-legacy]');
      if (linkBtn) {
        linkBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.openLinkLegacyRowModal(linkBtn.getAttribute('data-link-legacy'));
        });
      }

      tr.appendChild(nameTd);



      // 3. Days Cell Group (1 to 31)

      const daysContainerTd = document.createElement('td');

      daysContainerTd.colSpan = this.state.totalDays;

      daysContainerTd.className = 'p-0 border-b border-slate-300 h-[42px] align-middle';



      const flexRow = document.createElement('div');

      flexRow.className = 'flex h-[42px] items-stretch';



      let totalWorking = 0;
      let totalNight = 0;
      let totalOff = 0;
      let totalWeeklyOff = 0;
      let totalLeaves = 0;
      let totalSwaps = 0;



      for (let d = 0; d < this.state.totalDays; d++) {

        const rawShift = (eng.shifts && eng.shifts[d] !== undefined && eng.shifts[d] !== null) ? eng.shifts[d] : '';

        const shift = String(rawShift).trim().toUpperCase();

        const dayNum = d + 1;

        const cell = document.createElement('div');



        // Color Class: all codes starting with SW receive the Light Slate swap styling

        let shiftClass = '';

        let isBlank = false;

        if (!shift) {

          shiftClass = 'shift-EMPTY bg-white hover:bg-blue-50/70 text-transparent';

          isBlank = true;

        } else if (shift.startsWith('SW')) {

          shiftClass = `shift-SW shift-${shift}`;

        } else if (!SHIFTS[shift]) {

          shiftClass = 'shift-CUSTOM';

        } else {

          shiftClass = `shift-${shift}`;

        }



        // Locked Pin check (🔒)

        const isLocked = !isBlank && ((this.state.lockedCells[eng.name] && this.state.lockedCells[eng.name][dayNum]) || (shift === 'L') || shift.startsWith('SW'));

        const lockClass = isLocked ? 'cell-locked' : '';



        const isSwap = shift && shift.startsWith('SW');

        const swapDesc = isSwap ? ' (Swap OFF)' : '';

        const isVisible = isBlank || this.isShiftVisible(shift);



        if (!isVisible) {

          // Temporarily cleared/hidden by shift visibility filter (focus view)

          cell.className = `cell-box flex items-center justify-center cursor-pointer shift-cell-hidden ${lockClass}`;

          cell.innerHTML = `<span class="opacity-0 hover:opacity-100 text-[10px] text-slate-400 font-mono select-none">${shift}</span>`;

          cell.title = `${eng.name} • Day ${dayNum}: ${shift}${swapDesc} (Hidden by shift filter - click to inspect/edit)`;

        } else {

          cell.className = `cell-box flex items-center justify-center border-r border-slate-300 cursor-pointer text-[13px] font-extrabold transition hover:opacity-90 hover:ring-2 hover:ring-slate-800 ${shiftClass} ${lockClass}`;

          cell.textContent = shift || '';

          cell.title = isBlank

            ? `${eng.name} • Day ${dayNum}: Blank (Click to assign shift)`

            : `${eng.name} • Day ${dayNum}: ${shift}${swapDesc}${isLocked ? ' (🔒 Locked)' : ''}`;

        }

        cell.tabIndex = 0;
        cell.dataset.engIndex = actualIndex;
        cell.dataset.dayIndex = d;
        cell.dataset.engName = eng.name;

        // Restore highlight if cell is currently in batch selection
        if (this._selectedCellsMap && this._selectedCellsMap.has(`${actualIndex}_${d}`)) {
          cell.classList.add('shift-cell-selected');
        }

        cell.onmousedown = (e) => this.handleCellMouseDown(e, actualIndex, d, eng.name);
        cell.onmouseenter = (e) => this.handleCellMouseEnter(e, actualIndex, d, eng.name);
        cell.oncontextmenu = (e) => this.handleCellContextMenu(e, actualIndex, d, eng.name);
        cell.onclick = (e) => this.handleCellClick(e, actualIndex, d, eng.name, shift, isLocked);

        flexRow.appendChild(cell);



        // Stats calculation as per NOC operational standards:
        // - Working consists of FS, FG, G, SG, SS, NS
        // - Night only counts NS
        // - OFF counts OFF, L and all SW* offs
        const sClean = (shift || '').trim().toUpperCase();
        if (['FS', 'FG', 'G', 'SG', 'SS', 'NS'].includes(sClean)) {
          totalWorking++;
        }
        if (sClean === 'NS') {
          totalNight++;
        }
        if (sClean === 'OFF') {
          totalWeeklyOff++;
          totalOff++;
        } else if (sClean === 'L') {
          totalLeaves++;
          totalOff++;
        } else if (sClean.startsWith('SW')) {
          totalSwaps++;
          totalOff++;
        }

      }

      daysContainerTd.appendChild(flexRow);
      tr.appendChild(daysContainerTd);

      // 4. Stats Columns
      const wrkTd = document.createElement('td');
      wrkTd.className = 'cell-box font-black text-sm bg-slate-50 text-slate-900 border-l border-b border-slate-300 h-[42px] align-middle py-0';
      wrkTd.textContent = totalWorking;
      tr.appendChild(wrkTd);

      const nsTd = document.createElement('td');
      nsTd.className = 'cell-box font-black text-sm bg-indigo-50/50 text-indigo-950 border-l border-b border-slate-300 h-[42px] align-middle py-0';
      nsTd.textContent = totalNight;
      tr.appendChild(nsTd);

      let expectedMonthlyOffs = 0;
      if (isAdmin) {
        expectedMonthlyOffs = this._computeExpectedMonthlyOffs(
          eng,
          this.state.currentYear,
          this.state.currentMonth,
          this.state.totalDays
        ).expectedOffs;
      }

      const offTd = document.createElement('td');
      if (isAdmin) {
        const carryInCredit = getFulfilledCarryInCredit(rosterSwapLedger, eng);
        const adjustedExpectedOffs = expectedMonthlyOffs + carryInCredit;
        const actualWeeklyAndSwapOffs = totalWeeklyOff + totalSwaps;
        const isDeviated = expectedMonthlyOffs > 0 && actualWeeklyAndSwapOffs !== adjustedExpectedOffs;
        const baselineDetail = carryInCredit > 0
          ? `Base ${expectedMonthlyOffs} + ${carryInCredit} carried-in swap fulfilled = ${adjustedExpectedOffs}`
          : `${expectedMonthlyOffs} baseline`;
        const starMark = isDeviated ? `<span class="text-rose-600 dark:text-rose-400 font-black ml-0.5 text-xs inline-block leading-none" title="Swap + Weekly Off count deviates from expected (${actualWeeklyAndSwapOffs} vs ${adjustedExpectedOffs} | ${baselineDetail})">*</span>` : '';
        const expLabel = expectedMonthlyOffs > 0 ? `<span class="text-[8px] opacity-75">/${expectedMonthlyOffs}</span>` : '';
        offTd.className = 'off-stats-col-admin font-black text-sm bg-amber-50/50 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 border-l border-b border-slate-300 dark:border-slate-700 text-center px-1 py-0 h-[42px] align-middle whitespace-nowrap overflow-hidden';
        offTd.innerHTML = `
          <div class="flex flex-col items-center justify-center h-[42px] leading-none select-none cursor-pointer overflow-hidden" onclick="window.app?.openMonthlyOffsAuditModal?.()" title="Total Rest Days: ${totalOff}${isDeviated ? ' (Weekly Offs + Swaps: ' + actualWeeklyAndSwapOffs + ' deviates from ' + baselineDetail + ')' : (carryInCredit > 0 ? ' (Balanced: ' + actualWeeklyAndSwapOffs + ' = ' + baselineDetail + ')' : '')} (Weekly Offs: ${totalWeeklyOff}, Swap Offs: ${totalSwaps}, Approved Leaves: ${totalLeaves} | Expected Monthly Offs: ${baselineDetail}) - Click to inspect calendar breakdown">
            <span class="text-xs font-black text-amber-950 dark:text-amber-200 flex items-center justify-center leading-none">${totalOff}${starMark}</span>
            <div class="flex flex-nowrap items-center justify-center gap-0.5 text-[9px] font-extrabold tracking-tight mt-0.5 text-slate-500 whitespace-nowrap">
              <span class="px-1 py-px rounded bg-yellow-100 dark:bg-yellow-900/60 text-yellow-800 dark:text-yellow-300 whitespace-nowrap" title="Weekly Offs: ${totalWeeklyOff} (${baselineDetail})">${totalWeeklyOff}${expLabel} OFF</span>
              <span class="px-1 py-px rounded bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-300 whitespace-nowrap" title="Approved Leaves: ${totalLeaves}">${totalLeaves} L</span>
              <span class="px-1 py-px rounded bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-300 whitespace-nowrap" title="Swap Offs: ${totalSwaps}">${totalSwaps} SW</span>
            </div>
          </div>
        `;
      } else {
        offTd.className = 'cell-box font-black text-sm bg-amber-50/50 text-amber-950 border-l border-b border-slate-300 h-[42px] align-middle py-0';
        offTd.textContent = totalOff;
        offTd.title = `Total Off Days: ${totalOff}`;
      }
      tr.appendChild(offTd);



      // 5. STATUS Column (Section 4 Layout)

      const statusTd = document.createElement('td');

      statusTd.className = 'status-col bg-slate-50 border-l border-b border-slate-300 px-2 py-0 h-[42px] align-middle text-center';

      

      const engMeta = this._findEngineerMeta(eng) || { status: eng.status || 'Active' };

      statusTd.innerHTML = this.getStatusPillHtml(engMeta.status || 'Active');

      tr.appendChild(statusTd);



      fragment.appendChild(tr);

    });

    if (typeof tbody.replaceChildren === 'function') {
      tbody.replaceChildren(fragment);
    } else {
      tbody.innerHTML = '';
      tbody.appendChild(fragment);
    }

    if (animate) {
      triggerReveal(tbody);
    }

    this.renderDailyCoverage();

    this.runRuleAudit();
    if (typeof this.updateSwapDataBadge === 'function') {
      this.updateSwapDataBadge();
    }

    if (preserveScroll) {
      if (tableContainer) {
        tableContainer.scrollLeft = prevScrollLeft;
        tableContainer.scrollTop = prevScrollTop;
      }
      if (typeof window.scrollTo === 'function' && (window.scrollY !== prevWinY || window.scrollX !== prevWinX)) {
        try {
          window.scrollTo({ left: prevWinX, top: prevWinY, behavior: 'instant' });
        } catch (_) {
          window.scrollTo(prevWinX, prevWinY);
        }
      }
    }

  }



  getStatusPillHtml(status) {

    const isResigned = status === 'Resigned';

    const displayStatus = isResigned ? 'Resigned' : 'Active';

    const classes = isResigned

      ? 'text-[11px] font-bold px-2.5 py-1 rounded-full inline-block uppercase bg-red-100 text-red-900 border border-red-300 shadow-2xs'

      : 'text-[11px] font-bold px-2.5 py-1 rounded-full inline-block uppercase bg-emerald-100 text-emerald-900 border border-emerald-300 shadow-2xs';

    return `<span class="${classes}">${displayStatus}</span>`;

  }



  // --- Daily Coverage Footers ---

  renderDailyCoverage() {

    // Ensure footer colspan strictly matches current month totalDays

    if (this.dom.footerDayColTd) this.dom.footerDayColTd.colSpan = this.state.totalDays;

    if (this.dom.footerNightColTd) this.dom.footerNightColTd.colSpan = this.state.totalDays;



    const dayContainer = this.dom.coverageDayRow;

    const nightContainer = this.dom.coverageNightRow;

    if (dayContainer) dayContainer.innerHTML = '';

    if (nightContainer) nightContainer.innerHTML = '';



    const c = this.state.constraints || {};
    const minDayStaff = this._resolveConstraintThreshold(c.daytimeOverlapMin, 3);
    const minFs = this._resolveConstraintThreshold(c.fsMin, 1);
    const minSs = this._resolveConstraintThreshold(c.ssMin, 1);
    const hasAnyShifts = this.state.gridRoster.some(e => e.shifts && e.shifts.some(s => s && s.trim() !== ''));

    const activeAuthUser = (window.authService && window.authService.getCurrentUser()) || (this.state && this.state.currentUser) || null;
    const isAdmin = Boolean(activeAuthUser && (activeAuthUser.role === 'admin' || activeAuthUser.role === 'administrator' || activeAuthUser.username === 'admin'));

    const dayLabelSub = document.getElementById('footerDayLabelSub');
    if (dayLabelSub) {
      dayLabelSub.textContent = isAdmin ? '(Total | FS · SS)' : '(Combined Excl. NS)';
    }

    for (let d = 0; d < this.state.totalDays; d++) {
      let dayCount = 0;
      let fsCount = 0;
      let ssCount = 0;
      let otherDayCount = 0;
      let nsCount = 0;

      if (hasAnyShifts) {
        this.state.gridRoster.forEach(eng => {
          // Look up engineer metadata for role (case-insensitive across id/username/name)
          const meta = this._findEngineerMeta(eng);
          const role = String((meta && meta.role) || eng.role || 'engineer').trim().toLowerCase();

          // NOTE: Apprentice Engineers shifts are strictly NOT considered in coverage
          if (role === 'apprentice') {
            return;
          }

          const s = (eng.shifts[d] || '').trim().toUpperCase();
          if (s === 'NS') {
            nsCount++;
          } else if (s && s !== 'OFF' && !s.startsWith('SW') && s !== 'L') {
            // Combined Day Shift (all active operational shifts except Night Shift and Rest/Leave/Swap)
            dayCount++;
            if (s === 'FS') {
              fsCount++;
            } else if (s === 'SS') {
              ssCount++;
            } else {
              otherDayCount++;
            }
          }
        });
      }

      // Day Shift Cell (Target >= minDayStaff)
      if (dayContainer) {
        const dayCell = document.createElement('div');
        if (!hasAnyShifts) {
          dayCell.className = 'coverage-cell-box flex items-center justify-center border-r border-slate-300 text-slate-400 font-bold';
          dayCell.textContent = '—';
        } else if (isAdmin) {
          const isUnderstaffed = dayCount < minDayStaff;
          const isFsMissing = fsCount < minFs;
          const isSsMissing = ssCount < minSs;
          const hasDeskWarning = isFsMissing || isSsMissing;

          // Red core-desk warning (FS < fsMin or SS < ssMin) takes precedence over amber total understaffing
          const cellBgClass = hasDeskWarning
            ? 'bg-red-200 dark:bg-red-950/70 text-red-900 dark:text-red-200'
            : isUnderstaffed
              ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
              : 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300';

          const fsPillClass = isFsMissing
            ? 'px-[3px] py-[1px] rounded bg-[#ffffff] dark:bg-red-900 text-red-700 dark:text-red-100 border border-red-500 dark:border-red-400 font-black leading-none'
            : 'px-[3px] py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-black leading-none';

          const ssPillClass = isSsMissing
            ? 'px-[3px] py-[1px] rounded bg-[#ffffff] dark:bg-red-900 text-red-700 dark:text-red-100 border border-red-500 dark:border-red-400 font-black leading-none'
            : 'px-[3px] py-0.5 rounded bg-orange-100 dark:bg-orange-900/60 text-orange-800 dark:text-orange-300 font-black leading-none';

          const warnings = [];
          if (isFsMissing) warnings.push(`FS ${fsCount}/${minFs}`);
          if (isSsMissing) warnings.push(`SS ${ssCount}/${minSs}`);
          if (isUnderstaffed) warnings.push(`Day ${dayCount}/${minDayStaff}`);
          const warningSuffix = warnings.length > 0 ? ` | ⚠️ Shortfall: ${warnings.join(', ')}` : '';

          dayCell.className = `coverage-cell-box flex flex-col items-center justify-center border-r border-slate-300 leading-none py-0.5 select-none ${cellBgClass}`;
          dayCell.title = `Day Coverage: ${dayCount} (FS: ${fsCount}, SS: ${ssCount}, Other: ${otherDayCount}) - Rules: Day ≥${minDayStaff}, FS ≥${minFs}, SS ≥${minSs}${warningSuffix}`;
          dayCell.innerHTML = `
            <span class="text-xs font-black">${dayCount}</span>
            <div class="flex items-center gap-0.5 text-[9px] font-extrabold tracking-tight mt-0.5">
              <span class="${fsPillClass}" title="First Shift (FS): ${fsCount} (min ${minFs})">${fsCount}F</span>
              <span class="${ssPillClass}" title="Second Shift (SS): ${ssCount} (min ${minSs})">${ssCount}S</span>
            </div>
          `;
        } else {
          dayCell.className = `coverage-cell-box flex items-center justify-center border-r border-slate-300 font-black text-sm ${
            dayCount < minDayStaff ? 'bg-amber-100 text-amber-900 font-black' : 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300'
          }`;
          dayCell.textContent = dayCount;
          dayCell.title = `Day Coverage: ${dayCount} (Target ≥${minDayStaff})`;
        }
        dayContainer.appendChild(dayCell);
      }



      // Night Shift Cell (Target strictly == nightHeadcount)

      if (nightContainer) {

        const nightCell = document.createElement('div');

        if (!hasAnyShifts) {

          nightCell.className = 'cell-box flex items-center justify-center border-r border-slate-300 text-slate-400 font-bold';

          nightCell.textContent = '—';

        } else {

          let nsClass = 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 font-black text-sm';

          if (nsCount === 0) {

            nsClass = 'bg-red-200 text-red-900 font-black animate-pulse';

          } else if (nsCount !== c.nightHeadcount) {

            nsClass = 'bg-amber-200 text-amber-900 font-black';

          }

          nightCell.className = `cell-box flex items-center justify-center border-r border-slate-300 font-black text-sm ${nsClass}`;

          nightCell.textContent = nsCount;

        }

        nightContainer.appendChild(nightCell);

      }

    }

  }



  // --- Real-Time Rule Validator (Module 3) ---

  runRuleAudit() {

    const hasAnyShifts = this.state.gridRoster.some(e => e.shifts && e.shifts.some(s => s && s.trim() !== ''));

    if (!hasAnyShifts) {

      this.dom.ruleAuditAlertBanner.classList.add('hidden');

      return;

    }



    const audit = this.aiEngine.auditRoster(this.state.gridRoster, this.state.constraints, this.state.totalDays);

    this.state.auditState = audit;



    const allViolations = [

      ...audit.nightViolations,

      ...audit.deskViolations,

      ...audit.fatigueViolations

    ];



    const dashContainer = document.getElementById('dashRuleAuditContainer');
    if (dashContainer) {
      setBusy(dashContainer, false);
    }

    if (allViolations.length > 0) {
      this.dom.ruleAuditAlertBanner.classList.remove('hidden');
      this.dom.ruleAuditSummaryText.textContent = `Rule Audit Alert (${allViolations.length} issue${allViolations.length > 1 ? 's' : ''}):`;
      
      this.dom.ruleAuditChipsContainer.innerHTML = allViolations.slice(0, 4).map(v => `
        <span class="bg-red-600 text-white px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer hover:bg-red-700" title="${v.message}">
          ${v.day ? 'Day ' + v.day : ''} ${v.type || 'Rule Issue'}
        </span>
      `).join('') + (allViolations.length > 4 ? `<span class="text-xs text-red-700 font-bold">+${allViolations.length - 4} more</span>` : '');

      if (dashContainer) {
        dashContainer.innerHTML = `
          <div class="space-y-2">
            <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center justify-between">
              <span class="font-bold flex items-center gap-1.5">
                <i class="ph ph-warning-octagon text-rose-600 text-base"></i>
                ${allViolations.length} Active Operational Violation${allViolations.length > 1 ? 's' : ''} Detected
              </span>
              <span class="text-[10px] font-mono text-rose-700">Supervisor attention recommended</span>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              ${allViolations.slice(0, 5).map(v => `
                <span class="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 border border-rose-300 text-xs font-mono font-semibold" title="${v.message}">
                  ${v.day ? 'Day ' + v.day : ''} ${v.type || 'Rule Issue'}
                </span>
              `).join('')}
              ${allViolations.length > 5 ? `<span class="text-xs text-rose-700 font-bold">+${allViolations.length - 5} more</span>` : ''}
            </div>
          </div>
        `;
        triggerReveal(dashContainer);
      }
    } else {
      this.dom.ruleAuditAlertBanner.classList.add('hidden');
      if (dashContainer) {
        dashContainer.innerHTML = `
          <div class="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2.5">
            <i class="ph ph-check-circle text-emerald-600 dark:text-emerald-400 text-xl shrink-0"></i>
            <span>No rule violations detected — all shifts comply with NOC operational directives.</span>
          </div>
        `;
        triggerReveal(dashContainer);
      }
    }

    if (typeof this.refreshDashboardAnalytics === 'function') {
      this.refreshDashboardAnalytics();
    }

  }



  openAuditDetailsModal() {

    const audit = this.state.auditState || this.aiEngine.auditRoster(this.state.gridRoster, this.state.constraints, this.state.totalDays);

    const list = this.dom.auditDetailsList;

    list.innerHTML = '';



    const allViolations = [

      ...audit.nightViolations,

      ...audit.deskViolations,

      ...audit.fatigueViolations

    ];



    if (allViolations.length === 0) {

      list.innerHTML = '<div class="p-3 bg-emerald-50 text-emerald-800 rounded-lg font-bold">✅ 100% Compliant: Zero night coverage gaps, zero fatigue violations, core desks staffed!</div>';

    } else {

      allViolations.forEach(v => {

        const item = document.createElement('div');

        item.className = 'p-2.5 rounded bg-red-50 border border-red-200 text-red-900 text-xs flex items-center justify-between';

        item.innerHTML = `

          <span>⚠️ <strong>${v.type || 'FATIGUE_GUARD'}:</strong> ${v.message}</span>

          ${v.day ? `<button class="bg-red-600 text-white px-2 py-0.5 rounded text-[10px] font-bold" onclick="document.querySelector('[data-day=\\'${v.day}\\']')?.scrollIntoView({inline:'center',behavior:'smooth'})">Inspect Day ${v.day}</button>` : ''}

        `;

        list.appendChild(item);

      });

    }



    this.dom.auditDetailsModal.classList.remove('hidden');

  }



  // --- Multi-Cell Batch Range Selection (Click-and-Drag / Ctrl-Click) ---

  handleCellMouseDown(e, engIndex, dayIndex, engName) {
    if (e.button !== 0) return; // Only left click initiates drag
    const activeAuthUser = (window.authService && window.authService.getCurrentUser()) || null;
    if (activeAuthUser && activeAuthUser.role === 'manager') return; // Read-only for manager

    const isMultiKey = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!isMultiKey) {
      this.clearCellSelection();
    }
    this._isDraggingCells = true;
    this._dragStartCell = { engIndex, dayIndex, engName };
    this.toggleCellSelection(engIndex, dayIndex, engName, true);
  }

  handleCellMouseEnter(e, engIndex, dayIndex, engName) {
    if (!this._isDraggingCells || !this._dragStartCell) return;
    const startEng = this._dragStartCell.engIndex;
    const startDay = this._dragStartCell.dayIndex;
    const minEng = Math.min(startEng, engIndex);
    const maxEng = Math.max(startEng, engIndex);
    const minDay = Math.min(startDay, dayIndex);
    const maxDay = Math.max(startDay, dayIndex);

    // If not holding Ctrl/Cmd, selection is strictly the rectangle from dragStart to current
    if (!e.ctrlKey && !e.metaKey) {
      this.clearCellSelection(false);
    }

    for (let ei = minEng; ei <= maxEng; ei++) {
      const rowEng = this.state.gridRoster[ei];
      if (!rowEng) continue;
      for (let di = minDay; di <= maxDay; di++) {
        this.toggleCellSelection(ei, di, rowEng.name, true);
      }
    }
    this.updateBatchSelectionUI();
  }

  handleGridMouseUp() {
    if (this._isDraggingCells) {
      this._isDraggingCells = false;
      this.updateBatchSelectionUI();
    }
  }

  handleCellClick(e, engIndex, dayIndex, engName, shift, isLocked) {
    // If multiple cells were selected by dragging or Ctrl-click, don't open the modal!
    if (this._selectedCellsMap && this._selectedCellsMap.size > 1) {
      return;
    }
    this.openPicker(engIndex, dayIndex, engName, shift, isLocked);
  }

  handleCellContextMenu(e, engIndex, dayIndex, engName) {
    e.preventDefault();
    if (!this._selectedCellsMap || !this._selectedCellsMap.has(`${engIndex}_${dayIndex}`)) {
      this.clearCellSelection();
      this.toggleCellSelection(engIndex, dayIndex, engName, true);
    }
    this.updateBatchSelectionUI();
  }

  toggleCellSelection(engIndex, dayIndex, engName, forceSelect = null) {
    if (!this._selectedCellsMap) this._selectedCellsMap = new Map();
    const key = `${engIndex}_${dayIndex}`;
    const el = document.querySelector(`.cell-box[data-eng-index="${engIndex}"][data-day-index="${dayIndex}"]`);
    const isCurrentlySelected = this._selectedCellsMap.has(key);
    const shouldSelect = forceSelect !== null ? forceSelect : !isCurrentlySelected;

    if (shouldSelect) {
      this._selectedCellsMap.set(key, { engIndex, dayIndex, engName });
      if (el) el.classList.add('shift-cell-selected');
    } else {
      this._selectedCellsMap.delete(key);
      if (el) el.classList.remove('shift-cell-selected');
    }
  }

  clearCellSelection(hideUI = true) {
    if (this._selectedCellsMap) {
      document.querySelectorAll('.shift-cell-selected').forEach(el => el.classList.remove('shift-cell-selected'));
      this._selectedCellsMap.clear();
    }
    if (hideUI && this.dom.batchShiftActionBar) {
      this.dom.batchShiftActionBar.classList.add('hidden');
      this.dom.batchShiftActionBar.classList.remove('is-entering');
      this.dom.batchShiftActionBar.removeAttribute('data-positioned');
      this.unbindBatchBarRepositionListeners();
    }
  }

  bindBatchBarRepositionListeners() {
    if (this._batchBarListenersBound) return;
    this._batchBarListenersBound = true;
    this._batchBarRafId = null;
    this._onBatchBarViewportChange = () => {
      if (this._batchBarRafId) return;
      this._batchBarRafId = (typeof requestAnimationFrame === 'function')
        ? requestAnimationFrame(() => {
            this._batchBarRafId = null;
            this.positionBatchShiftActionBar();
          })
        : setTimeout(() => {
            this._batchBarRafId = null;
            this.positionBatchShiftActionBar();
          }, 16);
    };
    window.addEventListener('scroll', this._onBatchBarViewportChange, { passive: true, capture: true });
    window.addEventListener('resize', this._onBatchBarViewportChange, { passive: true });
  }

  unbindBatchBarRepositionListeners() {
    if (!this._batchBarListenersBound) return;
    this._batchBarListenersBound = false;
    if (this._batchBarRafId) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._batchBarRafId);
      else clearTimeout(this._batchBarRafId);
      this._batchBarRafId = null;
    }
    if (this._onBatchBarViewportChange) {
      window.removeEventListener('scroll', this._onBatchBarViewportChange, { capture: true });
      window.removeEventListener('resize', this._onBatchBarViewportChange);
    }
  }

  positionBatchShiftActionBar() {
    const bar = this.dom.batchShiftActionBar;
    if (!bar || bar.classList.contains('hidden')) return;

    const selectedEls = Array.from(document.querySelectorAll('.shift-cell-selected'));
    if (selectedEls.length === 0) return;

    let minTop = Infinity;
    let maxBottom = -Infinity;
    let minLeft = Infinity;
    let maxRight = -Infinity;

    selectedEls.forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (r.top < minTop) minTop = r.top;
      if (r.bottom > maxBottom) maxBottom = r.bottom;
      if (r.left < minLeft) minLeft = r.left;
      if (r.right > maxRight) maxRight = r.right;
    });

    if (!Number.isFinite(minTop)) return;

    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 720;
    const padX = 12;
    const padTop = 10;
    const padBottom = 16;
    const gap = 12;

    const barRect = bar.getBoundingClientRect();
    const barW = bar.offsetWidth || barRect.width || 360;
    const barH = bar.offsetHeight || barRect.height || 42;

    // Respect sticky Roster Matrix table header when visible
    let effectiveTopLimit = padTop;
    const thead = document.querySelector('#rosterTable thead');
    if (thead) {
      const thRect = thead.getBoundingClientRect();
      if (thRect.bottom > padTop && thRect.top < vh * 0.5) {
        effectiveTopLimit = Math.max(padTop, thRect.bottom + 6);
      }
    }

    // Vertical placement: prefer above selection -> flip below -> dock top clear of sticky header
    let placement = 'above';
    let top = minTop - barH - gap;

    if (top < effectiveTopLimit) {
      const belowTop = maxBottom + gap;
      if (belowTop + barH <= vh - padBottom) {
        placement = 'below';
        top = belowTop;
      } else {
        placement = 'docked-top';
        top = effectiveTopLimit;
      }
    }

    // Hard clamp inside viewport bounds
    const maxTop = Math.max(padTop, vh - barH - padBottom);
    top = Math.min(Math.max(top, padTop), maxTop);

    // Horizontal placement: center on selected bounding box, clamped safely inside viewport
    const selCenterX = (minLeft + maxRight) / 2;
    let left = placement === 'docked-top'
      ? (vw - barW) / 2
      : selCenterX - barW / 2;
    const maxLeft = Math.max(padX, vw - barW - padX);
    left = Math.min(Math.max(left, padX), maxLeft);

    // Aim arrow pointer precisely at selection center (clamped away from rounded corners)
    const arrowRawX = selCenterX - left;
    const arrowX = Math.min(Math.max(arrowRawX, 18), Math.max(18, barW - 18));

    bar.setAttribute('data-placement', placement);
    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
    bar.style.setProperty('--arrow-x', `${Math.round(arrowX)}px`);

    // Enable smooth damped slide only AFTER initial placement (prevents flying from 0,0)
    if (!bar.hasAttribute('data-positioned')) {
      requestAnimationFrame(() => {
        if (!bar.classList.contains('hidden')) {
          bar.setAttribute('data-positioned', 'true');
        }
      });
    }
  }

  updateBatchSelectionUI() {
    const bar = this.dom.batchShiftActionBar;
    if (!bar) return;
    const count = this._selectedCellsMap ? this._selectedCellsMap.size : 0;
    if (count > 1) {
      const wasHidden = bar.classList.contains('hidden');
      if (this.dom.batchShiftSelectionCount) {
        this.dom.batchShiftSelectionCount.textContent = `${count} sel`;
        this.dom.batchShiftSelectionCount.setAttribute('aria-label', `${count} days selected`);
      }
      if (wasHidden) {
        bar.removeAttribute('data-positioned');
        bar.classList.remove('hidden');
        this.positionBatchShiftActionBar();
        bar.classList.remove('is-entering');
        void bar.offsetWidth;
        bar.classList.add('is-entering');
        this.bindBatchBarRepositionListeners();
      } else {
        this.positionBatchShiftActionBar();
      }
    } else {
      bar.classList.add('hidden');
      bar.classList.remove('is-entering');
      bar.removeAttribute('data-positioned');
      this.unbindBatchBarRepositionListeners();
    }
  }

  applyBatchShift(shiftCode) {
    if (!this._selectedCellsMap || this._selectedCellsMap.size === 0) return;
    const count = this._selectedCellsMap.size;
    const label = shiftCode ? `Batch Set ${shiftCode} (${count} cells)` : `Batch Clear (${count} cells)`;

    this.recordHistorySnapshot(label);

    this._selectedCellsMap.forEach(({ engIndex, dayIndex, engName }) => {
      const eng = (engName && this.state.gridRoster.find(e => e.name === engName)) || this.state.gridRoster[engIndex];
      if (eng && Array.isArray(eng.shifts)) {
        const isLocked = Boolean(this.state.lockedCells && this.state.lockedCells[`${eng.name}_${dayIndex}`]);
        if (!isLocked) {
          eng.shifts[dayIndex] = shiftCode;
        }
      }
    });

    const tableContainer = this.dom.rosterTableBody?.closest('.nm-table-container');
    const prevWinX = window.scrollX || 0;
    const prevWinY = window.scrollY || 0;
    const prevScrollLeft = tableContainer ? tableContainer.scrollLeft : 0;
    const prevScrollTop = tableContainer ? tableContainer.scrollTop : 0;

    this.saveCurrentGridRoster();
    this.clearCellSelection();
    this.renderRoster({ preserveScroll: true, animate: false });
    if (typeof this.renderDailyCoverage === 'function') this.renderDailyCoverage();
    if (typeof this.runRuleAudit === 'function') this.runRuleAudit();
    if (tableContainer) {
      tableContainer.scrollLeft = prevScrollLeft;
      tableContainer.scrollTop = prevScrollTop;
    }
    if (typeof window.scrollTo === 'function' && (window.scrollY !== prevWinY || window.scrollX !== prevWinX)) {
      try {
        window.scrollTo({ left: prevWinX, top: prevWinY, behavior: 'instant' });
      } catch (_) {
        window.scrollTo(prevWinX, prevWinY);
      }
    }
    this.atlasService.notifyStatusChange('unsaved');
    this.showToast(`✅ Applied "${shiftCode || 'Clear'}" across ${count} days!`);
  }

  // --- Cell Override Popover (Module 4) ---

  openPicker(engIndex, dayIndex, engName, currentShift, isLocked) {

    const activeAuthUser = (window.authService && window.authService.getCurrentUser()) || null;

    if (activeAuthUser && activeAuthUser.role === 'manager') {

      return; // Read-only for manager

    }

    this.state.activeCell = { engIndex, dayIndex };
    const curShortMonths = monthNames('short');
    this.dom.pickerSubHeader.textContent = `${curShortMonths[this.state.currentMonth - 1]} ${dayIndex + 1} • ${engName}`;

    

    if (isLocked) {

      this.dom.pickerLockIndicator.classList.remove('hidden');

      this.dom.pickerLockCheckbox.checked = true;

    } else {

      this.dom.pickerLockIndicator.classList.add('hidden');

      this.dom.pickerLockCheckbox.checked = false;

    }



    // Populate Dynamic Peer Swap Buttons (SWM, SWDY, SWSH, SWSI, etc.)

    if (this.dom.pickerSwapButtonsContainer) {

      this.dom.pickerSwapButtonsContainer.innerHTML = '';

      const peers = this.state.engineersList.filter(e => e.status !== 'Resigned' && e.name !== engName);

      peers.forEach(peer => {

        const swCode = getEngineerSwapCode(peer.name, this.state.engineersList);

        const btn = document.createElement('button');

        btn.type = 'button';

        btn.className = 'btn-picker px-2 py-1.5 rounded shift-SW text-xs hover:scale-105 transition flex items-center gap-1 font-bold shadow-2xs';

        btn.dataset.code = swCode;

        btn.title = `Swap with ${peer.name} (${engName} gets OFF; ${peer.name} covers shift)`;

        btn.innerHTML = `<span class="text-amber-900 font-extrabold">${swCode}</span> <span class="text-[10px] font-normal text-slate-600 truncate max-w-[85px]">(${peer.name.split(' ')[0]})</span>`;

        btn.onclick = () => this.applyShiftToActiveCell(swCode);

        this.dom.pickerSwapButtonsContainer.appendChild(btn);

      });

    }



    this.resetPickerSheetStyles();
    this.dom.shiftPickerModal.classList.remove('hidden');

  }

  resetPickerSheetStyles() {
    const modal = this.dom.shiftPickerModal;
    const sheet = document.getElementById('shiftPickerSheet');
    if (sheet) {
      sheet.style.transition = '';
      sheet.style.transform = '';
    }
    if (modal) {
      modal.style.transition = '';
      modal.style.opacity = '';
    }
    this._pickerDismissing = false;
  }

  animateClosePicker() {
    if (this._pickerDismissing) return;
    const modal = this.dom.shiftPickerModal;
    const sheet = document.getElementById('shiftPickerSheet');
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!sheet || reduced) {
      this.closePicker();
      return;
    }
    this._pickerDismissing = true;
    sheet.style.transition = 'transform 210ms cubic-bezier(0.32, 0.72, 0, 1)';
    sheet.style.transform = 'translate3d(0, 100%, 0)';
    if (modal) {
      modal.style.transition = 'opacity 200ms ease';
      modal.style.opacity = '0';
    }
    setTimeout(() => {
      this.closePicker();
    }, 215);
  }

  bindShiftPickerGestures() {
    const modal = this.dom.shiftPickerModal;
    const sheet = document.getElementById('shiftPickerSheet');
    if (!modal || !sheet || this._shiftPickerGesturesBound) return;
    this._shiftPickerGesturesBound = true;

    let startY = 0;
    let startTime = 0;
    let currentDeltaY = 0;
    let canDrag = false;
    let isDragging = false;

    const isInsideScrolledChild = (target) => {
      let node = target;
      while (node && node !== sheet) {
        if (node.scrollHeight > node.clientHeight + 2 && node.scrollTop > 0) {
          return true;
        }
        node = node.parentElement;
      }
      return false;
    };

    sheet.addEventListener('touchstart', (e) => {
      if (modal.classList.contains('hidden') || this._pickerDismissing) return;
      if (!e.touches || e.touches.length !== 1) return;
      const target = e.target;
      const inDragZone = Boolean(target && target.closest && target.closest('[data-picker-drag-zone="true"]'));
      if (inDragZone) {
        canDrag = true;
      } else if (sheet.scrollTop <= 0 && !isInsideScrolledChild(target)) {
        canDrag = true;
      } else {
        canDrag = false;
      }
      isDragging = false;
      currentDeltaY = 0;
      startY = e.touches[0].clientY;
      startTime = Date.now();
    }, { passive: true });

    sheet.addEventListener('touchmove', (e) => {
      if (!canDrag || !e.touches || e.touches.length !== 1 || this._pickerDismissing) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0) {
        if (isDragging) {
          currentDeltaY = 0;
          sheet.style.transform = 'translate3d(0, 0, 0)';
          modal.style.opacity = '1';
        }
        return;
      }
      if (!isDragging && dy < 6) return;
      isDragging = true;
      currentDeltaY = dy;
      if (e.cancelable) e.preventDefault();
      sheet.style.transition = 'none';
      sheet.style.transform = `translate3d(0, ${Math.round(dy)}px, 0)`;
      const fade = Math.max(0.35, 1 - dy / 340);
      modal.style.transition = 'none';
      modal.style.opacity = String(fade);
    }, { passive: false });

    const finishDrag = () => {
      if (!canDrag) return;
      canDrag = false;
      if (!isDragging) return;
      isDragging = false;
      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = currentDeltaY / elapsed;
      if (currentDeltaY >= 90 || (currentDeltaY >= 40 && velocity >= 0.45)) {
        this.animateClosePicker();
      } else {
        sheet.style.transition = 'transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1)';
        sheet.style.transform = 'translate3d(0, 0, 0)';
        modal.style.transition = 'opacity 180ms ease';
        modal.style.opacity = '1';
        setTimeout(() => {
          if (!this._pickerDismissing && !modal.classList.contains('hidden')) {
            sheet.style.transition = '';
            sheet.style.transform = '';
            modal.style.transition = '';
            modal.style.opacity = '';
          }
        }, 270);
      }
      currentDeltaY = 0;
    };

    sheet.addEventListener('touchend', finishDrag, { passive: true });
    sheet.addEventListener('touchcancel', finishDrag, { passive: true });
  }

  closePicker() {

    this.dom.shiftPickerModal.classList.add('hidden');
    this.resetPickerSheetStyles();

    this.state.activeCell = null;

  }



  recordHistorySnapshot(label = 'Roster Edit') {
    if (!Array.isArray(this.state.gridRoster)) return;
    const snapshot = {
      gridRoster: JSON.parse(JSON.stringify(this.state.gridRoster)),
      lockedCells: JSON.parse(JSON.stringify(this.state.lockedCells || {})),
      year: this.state.currentYear,
      month: this.state.currentMonth,
      label
    };
    if (!Array.isArray(this.state.undoStack)) this.state.undoStack = [];
    this.state.undoStack.push(snapshot);
    if (this.state.undoStack.length > 50) {
      this.state.undoStack.shift();
    }
    this.state.redoStack = [];
  }

  undoRosterEdit() {
    if (!Array.isArray(this.state.undoStack) || this.state.undoStack.length === 0) {
      this.showToast('Nothing to undo (Ctrl+Z)', 'info');
      return;
    }
    const currentSnapshot = {
      gridRoster: JSON.parse(JSON.stringify(this.state.gridRoster)),
      lockedCells: JSON.parse(JSON.stringify(this.state.lockedCells || {})),
      year: this.state.currentYear,
      month: this.state.currentMonth,
      label: 'Current State'
    };
    if (!Array.isArray(this.state.redoStack)) this.state.redoStack = [];
    this.state.redoStack.push(currentSnapshot);

    const prev = this.state.undoStack.pop();
    this.state.gridRoster = prev.gridRoster;
    this.state.lockedCells = prev.lockedCells;
    if (prev.year !== this.state.currentYear || prev.month !== this.state.currentMonth) {
      this.state.currentYear = prev.year;
      this.state.currentMonth = prev.month;
      if (this.dom.monthSelect) {
        this.dom.monthSelect.value = `${prev.year}-${String(prev.month).padStart(2, '0')}`;
      }
      this.renderHeaders();
    }
    this.saveCurrentGridRoster();
    this.saveLockedCells();
    this.renderRoster();
    if (typeof this.renderDailyCoverage === 'function') this.renderDailyCoverage();
    if (typeof this.runRuleAudit === 'function') this.runRuleAudit();
    this.atlasService.notifyStatusChange('unsaved');
    this.showToast(`Undone: ${prev.label || 'Roster Edit'} (Ctrl+Z)`);
  }

  redoRosterEdit() {
    if (!Array.isArray(this.state.redoStack) || this.state.redoStack.length === 0) {
      this.showToast('Nothing to redo (Ctrl+Y)', 'info');
      return;
    }
    const currentSnapshot = {
      gridRoster: JSON.parse(JSON.stringify(this.state.gridRoster)),
      lockedCells: JSON.parse(JSON.stringify(this.state.lockedCells || {})),
      year: this.state.currentYear,
      month: this.state.currentMonth,
      label: 'Current State'
    };
    this.state.undoStack.push(currentSnapshot);

    const next = this.state.redoStack.pop();
    this.state.gridRoster = next.gridRoster;
    this.state.lockedCells = next.lockedCells;
    if (next.year !== this.state.currentYear || next.month !== this.state.currentMonth) {
      this.state.currentYear = next.year;
      this.state.currentMonth = next.month;
      if (this.dom.monthSelect) {
        this.dom.monthSelect.value = `${next.year}-${String(next.month).padStart(2, '0')}`;
      }
      this.renderHeaders();
    }
    this.saveCurrentGridRoster();
    this.saveLockedCells();
    this.renderRoster();
    if (typeof this.renderDailyCoverage === 'function') this.renderDailyCoverage();
    if (typeof this.runRuleAudit === 'function') this.runRuleAudit();
    this.atlasService.notifyStatusChange('unsaved');
    this.showToast(`Redone: ${next.label || 'Roster Edit'} (Ctrl+Y)`);
  }

  applyShiftToActiveCell(shiftCode) {
    if (!this.state.activeCell) return;
    const { engIndex, dayIndex } = this.state.activeCell;
    const engName = this.state.gridRoster[engIndex].name;
    const dayNum = dayIndex + 1;
    const normalizedCode = (shiftCode || '').trim().toUpperCase();

    this.recordHistorySnapshot(`Update ${engName} Day ${dayNum} to [${normalizedCode || 'Blank'}]`);

    this.state.gridRoster[engIndex].shifts[dayIndex] = normalizedCode;



    if (this.dom.pickerLockCheckbox.checked || normalizedCode === 'L' || (normalizedCode && normalizedCode.startsWith('SW'))) {

      if (!this.state.lockedCells[engName]) this.state.lockedCells[engName] = {};

      this.state.lockedCells[engName][dayNum] = true;

    } else if (this.state.lockedCells[engName]) {

      delete this.state.lockedCells[engName][dayNum];

    }



    this.saveLockedCells();

    this.saveCurrentGridRoster();

    this.renderRoster();

    this.closePicker();

    this.atlasService.notifyStatusChange('unsaved');

    if (normalizedCode) {

      this.showToast(`Updated ${engName} to [${normalizedCode}] on Day ${dayNum}`);

    } else {

      this.showToast(`Cleared Day ${dayNum} for ${engName}`);

    }

  }



  // --- MODAL 1: Engineer Directory & Lifecycle Management (Module A) ---

  openTeamModal() {

    this.renderTeamTable();

    this.dom.engineerFormContainer.classList.add('hidden');

    this.dom.teamModal.classList.remove('hidden');

  }



  renderTeamTable() {

    const tbody = this.dom.teamTableBody;

    if (!tbody) {
      this.renderTeamTab();
      return;
    }

    tbody.innerHTML = '';



    // Maintain Weekoffs Day Order

    this.state.engineersList = this.sortEngineersByWeekOffs(this.state.engineersList);



    this.state.engineersList.forEach((eng, idx) => {

      const tr = document.createElement('tr');

      const isEditing = this.state.editingEngineerId && (eng.id === this.state.editingEngineerId || eng.name === this.state.editingEngineerId);

      tr.className = isEditing ? 'bg-blue-50/80 border-l-4 border-l-blue-600 transition' : 'hover:bg-slate-50 transition';



      const statusPillHtml = this.getStatusPillHtml(eng.status);



      let roleBadgeHtml = '';

      if (eng.role === 'admin') {

        roleBadgeHtml = '<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-purple-100 text-purple-700 border border-purple-200">Lead Admin</span>';

      } else if (eng.role === 'manager') {

        roleBadgeHtml = '<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200 inline-flex items-center gap-1"><i class="ph ph-briefcase"></i> Operations Manager</span>';

      } else if (eng.role === 'apprentice') {

        roleBadgeHtml = '<span class="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-700 border border-amber-300 inline-flex items-center gap-1"><i class="ph ph-student"></i> Apprentice</span>';

      } else {

        roleBadgeHtml = '<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-sky-100 text-sky-700 border border-sky-200">NOC Engineer</span>';

      }



      const username = this.getEngineerUsername(eng);

      tr.innerHTML = `

        <td class="p-2.5">

          <div class="font-bold text-slate-900">${toProperCase(eng.name)}</div>

          <div class="text-[11px] text-slate-500">${toProperCase(eng.full_name) || '—'}</div>

        </td>

        <td class="p-2.5">

          <span class="inline-flex items-center gap-1 font-mono font-bold text-xs px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-2xs" title="Portal Login Username">

            <i class="ph ph-user text-xs text-indigo-500"></i>

            ${username}

          </span>

        </td>

        <td class="p-2.5">

          <div class="text-slate-800">${eng.email || '—'}</div>

          <div class="text-[11px] text-slate-400 font-mono">${eng.phone || '—'}</div>

        </td>

        <td class="p-2.5">${roleBadgeHtml}</td>

        <td class="p-2.5">${statusPillHtml}</td>

        <td class="p-2.5">

          <div class="flex gap-1">

            <span class="px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-900 text-[10px] font-bold border border-yellow-300">

              ${(eng.default_weekly_offs && eng.default_weekly_offs[0]) ? eng.default_weekly_offs[0].substring(0, 3) : 'OFF'}

            </span>

            <span class="px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-900 text-[10px] font-bold border border-yellow-300">

              ${(eng.default_weekly_offs && eng.default_weekly_offs[1]) ? eng.default_weekly_offs[1].substring(0, 3) : 'OFF'}

            </span>

          </div>

        </td>

        <td class="p-2.5 text-[11px] font-mono">
          <div>Join: ${eng.join_date || '—'}</div>
          ${eng.birthday ? `<div class="text-amber-600 font-semibold">🎂 ${eng.birthday}</div>` : ''}
          ${eng.resignation_date ? `<div class="text-red-600">Exit: ${eng.resignation_date}</div>` : ''}
        </td>

        <td class="p-2.5 text-right space-x-1.5 whitespace-nowrap sticky right-0 ${isEditing ? 'bg-blue-50' : 'bg-white'} shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)] min-w-[140px]">

          <button type="button" data-action="edit-engineer" data-idx="${idx}" data-id="${eng.id || ''}" data-name="${eng.name || ''}" class="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 rounded text-xs font-bold transition shadow-xs cursor-pointer">

            <i class="ph ph-pencil-simple text-xs"></i> Edit

          </button>

          <button type="button" data-action="retire-engineer" data-idx="${idx}" data-id="${eng.id || ''}" data-name="${eng.name || ''}" class="inline-flex items-center gap-1 bg-slate-100 hover:bg-red-50 text-slate-700 hover:text-red-700 border border-slate-300 hover:border-red-200 px-2 py-1 rounded text-xs font-semibold transition cursor-pointer">

            ${eng.status === 'Resigned' ? '<span class="text-emerald-700 font-bold"><i class="ph ph-check-circle text-emerald-600"></i> Activate</span>' : '<i class="ph ph-user-minus text-slate-400"></i> Retire'}

          </button>

        </td>

      `;



      tbody.appendChild(tr);

    });

    this.renderTeamTab();

  }



  openEngineerFormByIdOrIndex(target) {

    let eng = null;

    let idx = -1;

    if (typeof target === 'number') {

      idx = target;

      eng = this.state.engineersList[idx];

    } else if (typeof target === 'string') {

      const trimmed = target.trim();

      idx = this.state.engineersList.findIndex(e => (e.id && e.id === trimmed) || (e.name && e.name.toUpperCase() === trimmed.toUpperCase()));

      if (idx >= 0) {

        eng = this.state.engineersList[idx];

      } else if (!isNaN(trimmed) && trimmed !== '') {

        idx = parseInt(trimmed, 10);

        eng = this.state.engineersList[idx];

      }

    }

    if (eng) {

      this.openEngineerForm(eng, idx);

    }

  }



  openEngineerFormByIndex(idx) {

    this.openEngineerForm(this.state.engineersList[idx], idx);

  }



  openEngineerForm(eng = null, idx = null) {

    this.state.editingEngineerId = eng ? eng.id : null;

    if (this.dom.teamModal) this.dom.teamModal.classList.remove('hidden');

    this.dom.engineerFormContainer.classList.remove('hidden');

    const modalTitleEl = document.getElementById('engineerModalMainTitle');
    const modalSubtitleEl = document.getElementById('engineerModalMainSubtitle');

    if (eng) {

      const username = this.getEngineerUsername(eng);

      if (modalTitleEl) modalTitleEl.textContent = `Edit Account Details: ${eng.name}`;
      if (modalSubtitleEl) modalSubtitleEl.textContent = 'Update profile, domain credentials, and operational role';

      this.dom.engineerFormTitle.innerHTML = `<i class="ph ph-pencil-simple text-blue-600"></i> Edit Account Details: <span class="text-blue-700 font-black">${eng.name}</span> <span class="ml-2 font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200">@${username}</span>`;

      if (this.dom.btnSaveEngineerForm) this.dom.btnSaveEngineerForm.innerHTML = '<i class="ph ph-check"></i> Save Changes';

      this.dom.formEngId.value = eng.id || '';

      this.dom.formEngName.value = eng.name || '';

      if (this.dom.formEngUsername) this.dom.formEngUsername.value = username;

      this.dom.formEngFullName.value = eng.full_name || '';

      this.dom.formEngEmail.value = eng.email || '';

      this.dom.formEngPhone.value = eng.phone || '';

      this.dom.formEngRole.value = eng.role || 'engineer';
      const r = (eng.role || 'engineer').toLowerCase();
      if (this.dom.formApprenticeOffPatternContainer) {
        if (r === 'apprentice') {
          this.dom.formApprenticeOffPatternContainer.classList.remove('hidden');
        } else {
          this.dom.formApprenticeOffPatternContainer.classList.add('hidden');
        }
      }
      if (this.dom.formEngApprenticeOffPattern) {
        this.dom.formEngApprenticeOffPattern.value = eng.apprentice_off_pattern || 'alternating';
      }

      this.dom.formEngStatus.value = eng.status || 'Active';

      this.dom.formEngJoinDate.value = eng.join_date || '';
      if (this.dom.formEngBirthday) this.dom.formEngBirthday.value = eng.birthday || '';
      this.dom.formEngResignDate.value = eng.resignation_date || '';

      

      const offs = eng.default_weekly_offs || ['Saturday', 'Sunday'];

      this.dom.formEngOff1.value = offs[0] || 'Saturday';

      this.dom.formEngOff2.value = offs[1] || 'Sunday';

      if (this.dom.formEngOffsContainer) {
        const r = (eng.role || 'engineer').toLowerCase();
        if (r === 'admin' || r === 'manager') {
          this.dom.formEngOffsContainer.classList.add('hidden');
        } else {
          this.dom.formEngOffsContainer.classList.remove('hidden');
        }
      }

      if (this.dom.btnDeleteEngineerForm) this.dom.btnDeleteEngineerForm.classList.remove('hidden');

    } else {

      if (modalTitleEl) modalTitleEl.textContent = 'Register New Account';
      if (modalSubtitleEl) modalSubtitleEl.textContent = 'Create new engineer, manager, or admin credential profile';

      this.dom.engineerFormTitle.innerHTML = `<i class="ph ph-user-plus text-blue-600"></i> Register New Account`;

      if (this.dom.formEngOffsContainer) {
        this.dom.formEngOffsContainer.classList.remove('hidden');
      }

      if (this.dom.btnSaveEngineerForm) this.dom.btnSaveEngineerForm.innerHTML = '<i class="ph ph-user-plus"></i> Create Account';

      this.dom.formEngId.value = `eng_${Date.now().toString().slice(-4)}`;

      this.dom.formEngName.value = '';

      if (this.dom.formEngUsername) this.dom.formEngUsername.value = '';

      this.dom.formEngFullName.value = '';

      this.dom.formEngEmail.value = '';

      this.dom.formEngPhone.value = '';

      this.dom.formEngRole.value = 'engineer';
      if (this.dom.formApprenticeOffPatternContainer) {
        this.dom.formApprenticeOffPatternContainer.classList.add('hidden');
      }
      if (this.dom.formEngApprenticeOffPattern) {
        this.dom.formEngApprenticeOffPattern.value = 'alternating';
      }

      this.dom.formEngStatus.value = 'Active';

      this.dom.formEngJoinDate.value = new Date().toISOString().split('T')[0];
      if (this.dom.formEngBirthday) this.dom.formEngBirthday.value = '';
      this.dom.formEngResignDate.value = '';

      this.dom.formEngOff1.value = 'Saturday';

      this.dom.formEngOff2.value = 'Sunday';

      if (this.dom.btnDeleteEngineerForm) this.dom.btnDeleteEngineerForm.classList.add('hidden');

    }



    // Auto-scroll directly to editing section with smooth animation

    this.dom.engineerFormContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    setTimeout(() => {

      if (this.dom.formEngName) this.dom.formEngName.focus();

    }, 120);



    // Re-render table and tab

    this.renderTeamTable();
    this.renderTeamTab();

  }



  closeEngineerForm() {
    this.state.editingEngineerId = null;
    if (this.dom.teamModal) this.dom.teamModal.classList.add('hidden');
    this.dom.engineerFormContainer.classList.add('hidden');
    if (this.dom.btnDeleteEngineerForm) this.dom.btnDeleteEngineerForm.classList.add('hidden');
    this.renderTeamTable();
    this.renderTeamTab();
  }

  async handleDeleteEngineer() {

    const id = this.dom.formEngId.value.trim();

    const name = this.dom.formEngName.value.trim().toUpperCase();

    const username = this.dom.formEngUsername ? this.dom.formEngUsername.value.trim().toLowerCase() : '';



    if (!id && !name) {

      alert('Unable to identify engineer to delete.');

      return;

    }



    const confirmMsg = `Are you sure you want to permanently delete account "${name}"?\n\nThis will remove them from the active directory, system database, and roster grids.`;

    if (!window.confirm(confirmMsg)) {

      return;

    }



    try {
      const authHeaders = this.atlasService ? this.atlasService.getAuthHeaders() : { 'Content-Type': 'application/json' };
      const res = await fetch('/api/engineers/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ id, name, username })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        console.log(`[DeleteEngineer] Server confirmed deletion: ${data.message}`);
      }
    } catch (err) {
      console.warn(`[DeleteEngineer] Server delete request warning:`, err);
    }



    // Remove from local state

    this.state.engineersList = this.state.engineersList.filter(e => {

      const matchId = id && e.id === id;

      const matchName = name && e.name.toUpperCase() === name;

      const matchUser = username && e.username && e.username.toLowerCase() === username;

      return !(matchId || matchName || matchUser);

    });



    this.saveEngineersList();

    if (typeof window !== 'undefined' && window.authService && typeof window.authService.syncEngineersList === 'function') {

      window.authService.syncEngineersList(this.state.engineersList);

    }



    this.closeEngineerForm();

    this.renderTeamTable();

    this.showToast(`Account "${name}" has been permanently deleted.`);

  }



  resetEngineerFormFields() {

    this.dom.formEngName.value = '';

    if (this.dom.formEngUsername) this.dom.formEngUsername.value = '';

    this.dom.formEngFullName.value = '';

    this.dom.formEngEmail.value = '';

    this.dom.formEngPhone.value = '';

    this.dom.formEngRole.value = 'engineer';

    this.dom.formEngStatus.value = 'Active';

    this.dom.formEngJoinDate.value = new Date().toISOString().split('T')[0];

    this.dom.formEngResignDate.value = '';

    this.dom.formEngOff1.value = 'Saturday';

    this.dom.formEngOff2.value = 'Sunday';

    if (this.dom.formEngName) this.dom.formEngName.focus();

  }



  handleSaveEngineer() {
    try {
      const id = this.dom.formEngId.value.trim() || `eng_${Date.now().toString().slice(-4)}`;

      const name = this.dom.formEngName.value.trim().toUpperCase();

      const email = this.dom.formEngEmail.value.trim();

      const rawUser = this.dom.formEngUsername ? this.dom.formEngUsername.value.trim().toLowerCase() : '';

      const username = rawUser || this.getEngineerUsername({ name, email });

      const fullName = this.dom.formEngFullName.value.trim();

      const phone = this.dom.formEngPhone.value.trim();

      const role = this.dom.formEngRole.value;

      const status = this.dom.formEngStatus.value;

      const joinDate = this.dom.formEngJoinDate.value || null;
      const birthday = (this.dom.formEngBirthday && this.dom.formEngBirthday.value) ? this.dom.formEngBirthday.value : null;
      const resignDate = this.dom.formEngResignDate.value || null;

      const off1 = (this.dom.formEngOff1 && this.dom.formEngOff1.value) || 'Saturday';

      const off2 = (this.dom.formEngOff2 && this.dom.formEngOff2.value) || 'Sunday';

      if (!name) {

        alert('Roster display name is required.');

        return;

      }



      // Match primarily on username, or id, or original name being edited to prevent duplicate entries on rename

      const editingUser = (this.state.editingEngineerId && this.state.engineersList.find(e => e.username === this.state.editingEngineerId || e.id === this.state.editingEngineerId)) || null;

      const existingIdx = this.state.engineersList.findIndex(e => 

        (editingUser && (e.username === editingUser.username || e.id === editingUser.id)) ||

        (username && e.username && e.username.toLowerCase() === username.toLowerCase()) ||

        (e.id && e.id === id) ||

        (e.name && e.name.trim().toUpperCase() === name)

      );

      const resolvedUsername = username || (editingUser && editingUser.username) || name.toLowerCase().replace(/[\s\W]+/g, '');
      const oldUsername = (editingUser && editingUser.username) ? editingUser.username.trim().toLowerCase() : null;

      const isLeadership = (role === 'admin' || role === 'manager');
      const resolvedOffs = isLeadership ? [] : [off1, off2];

      const apprenticeOffPattern = (role === 'apprentice' && this.dom.formEngApprenticeOffPattern)
        ? (this.dom.formEngApprenticeOffPattern.value || 'alternating')
        : null;

      const engData = {
        name,
        full_name: fullName,
        username: resolvedUsername,
        email,
        phone,
        role,
        status,
        default_weekly_offs: resolvedOffs,
        apprentice_off_pattern: apprenticeOffPattern,
        join_date: joinDate,
        birthday: birthday,
        resignation_date: resignDate,
        preferred_shifts: (editingUser && editingUser.preferred_shifts) || ["FS", "FG", "SS"]
      };

      if (editingUser) {
        if (editingUser.include_in_roster !== undefined) engData.include_in_roster = editingUser.include_in_roster;
        if (editingUser.display_order !== undefined) engData.display_order = editingUser.display_order;
        if (editingUser.swap_code !== undefined) engData.swap_code = editingUser.swap_code;
      }

      if (oldUsername && oldUsername !== resolvedUsername.toLowerCase()) {
        engData.original_username = oldUsername;
      }

      const isResignedForCurrentView = this.isEngineerResignedForPeriod(engData, this.state.currentYear, this.state.currentMonth);

      if (existingIdx >= 0) {
        this.state.engineersList[existingIdx] = engData;
        if (isResignedForCurrentView || isLeadership) {
          this.state.gridRoster = this.state.gridRoster.filter(e => (e.name && e.name.trim().toUpperCase() !== name) && e.id !== id);
        } else {
          const gridIdx = this.state.gridRoster.findIndex(e => (editingUser && (e.name === editingUser.name || e.username === editingUser.username)) || (e.name && e.name.trim().toUpperCase() === name) || e.id === id);
          if (gridIdx >= 0) {
            this.state.gridRoster[gridIdx].name = name;
            this.state.gridRoster[gridIdx].status = status;
            this.state.gridRoster[gridIdx].role = role;
            this.state.gridRoster[gridIdx].default_weekly_offs = resolvedOffs;
          } else if (status === 'Active' && !isLeadership) {
            this.state.gridRoster.push({
              id,
              name,
              shifts: new Array(this.state.totalDays || 30).fill('OFF'),
              status: 'Active',
              role,
              default_weekly_offs: resolvedOffs
            });
          }
        }
      } else {
        this.state.engineersList.push(engData);
        if (!isResignedForCurrentView && !isLeadership) {
          const newShifts = new Array(this.state.totalDays || 30).fill('OFF');

          this.state.gridRoster.push({

            id,

            name,

            shifts: newShifts,

            status,

            role,

            default_weekly_offs: resolvedOffs

          });

        }

      }



      this.state.engineersList = this.sortEngineersByWeekOffs(this.state.engineersList);

      this.state.gridRoster = this.sortGridRosterByWeekOffs(this.state.gridRoster);



      this.saveEngineersList();

      this.saveCurrentGridRoster();

      this.updateTeamBadge();

      this.renderTeamTable();

      this.renderTeamTab();

      this.renderRoster();

      this.closeEngineerForm();



      // 1. Sync updated profile into authService if available
      if (typeof window !== 'undefined' && window.authService && typeof window.authService.syncEngineerProfile === 'function') {

        window.authService.syncEngineerProfile(engData);

      }



      // 2. Persist to system database asynchronously

      const payloadToSync = JSON.parse(JSON.stringify(engData));

      if (this.atlasService && typeof this.atlasService.saveEngineers === 'function') {
        this.atlasService.saveEngineers([payloadToSync]).then(res => {

          if (res && res.success) {

            this.atlasService.notifyStatusChange('synced');

            console.log(`[Account Directory] Saved account ${resolvedUsername} to database.`);

          }

        }).catch(err => {

          console.warn('[Account Directory] Failed to save account:', err);

        });
      }



      delete engData.password;



      this.showToast('Account directory updated successfully.');
    } catch (err) {
      console.error('[Account Save Error]:', err);
      alert(`Error saving account: ${err.message || 'Please check form fields'}`);
    }

  }



  toggleRetireEngineer(target) {

    let eng = null;

    let idx = -1;



    if (typeof target === 'number') {

      idx = target;

      eng = this.state.engineersList[idx];

    } else if (typeof target === 'string') {

      const trimmed = target.trim();

      idx = this.state.engineersList.findIndex(e => (e.id && e.id === trimmed) || (e.name && e.name.toUpperCase() === trimmed.toUpperCase()));

      if (idx >= 0) {

        eng = this.state.engineersList[idx];

      } else if (!isNaN(trimmed) && trimmed !== '') {

        idx = parseInt(trimmed, 10);

        eng = this.state.engineersList[idx];

      }

    }

    if (!eng) return;



    if (eng.status === 'Resigned') {

      eng.status = 'Active';

      eng.resignation_date = null;

      this.showToast(`${eng.name} reactivated!`);

    } else {

      eng.status = 'Resigned';

      eng.resignation_date = new Date().toISOString().split('T')[0];

      this.showToast(`${eng.name} marked as Resigned (excluded from upcoming month rosters).`);

    }



    // Keep active edit form in sync if currently open on this engineer

    if (this.state.editingEngineerId && (this.state.editingEngineerId === eng.id || this.state.editingEngineerId === eng.name)) {

      if (this.dom.formEngStatus) this.dom.formEngStatus.value = eng.status;

      if (this.dom.formEngResignDate) this.dom.formEngResignDate.value = eng.resignation_date || '';

    }



    const isResignedForCurrentView = this.isEngineerResignedForPeriod(eng, this.state.currentYear, this.state.currentMonth);

    if (isResignedForCurrentView || this.isLeadershipAccount(eng)) {
      this.state.gridRoster = this.state.gridRoster.filter(e => e.name !== eng.name && (!eng.id || e.id !== eng.id));
    } else if (eng.status === 'Active' && !this.isLeadershipAccount(eng)) {
      const gridIdx = this.state.gridRoster.findIndex(e => e.name === eng.name || (eng.id && e.id === eng.id));
      if (gridIdx < 0) {

        this.state.gridRoster.push({

          id: eng.id,

          name: eng.name,

          shifts: new Array(this.state.totalDays).fill('OFF'),

          status: 'Active',

          role: eng.role || 'engineer'

        });

      } else {

        this.state.gridRoster[gridIdx].status = 'Active';

      }

    } else {

      const gridIdx = this.state.gridRoster.findIndex(e => e.name === eng.name || (eng.id && e.id === eng.id));

      if (gridIdx >= 0) {

        this.state.gridRoster[gridIdx].status = eng.status;

      }

    }



    this.saveEngineersList();

    this.saveCurrentGridRoster();

    this.atlasService.saveEngineers(this.state.engineersList);

    if (typeof window !== 'undefined' && window.authService && typeof window.authService.syncEngineersList === 'function') {

      window.authService.syncEngineersList(this.state.engineersList);

    }

    this.updateTeamBadge();

    this.renderTeamTable();

    this.renderRoster();

  }



  // --- MODAL 2: Operational Constraints (Module B) ---

  openConstraintsModal() {

    const c = this.state.constraints || {};

    this.dom.cfgNightHeadcount.value = this._resolveConstraintThreshold(c.nightHeadcount, 1);

    this.dom.cfgFsMin.value = this._resolveConstraintThreshold(c.fsMin, 1);

    this.dom.cfgSsMin.value = this._resolveConstraintThreshold(c.ssMin, 1);

    this.dom.cfgDaytimeOverlap.value = this._resolveConstraintThreshold(c.daytimeOverlapMin, 3);

    this.dom.cfgPostNightRest.value = String(this._resolveConstraintThreshold(c.postNightRestDays, 2));

    this.dom.cfgMaxConsecutive.value = this._resolveConstraintThreshold(c.maxConsecutiveDays, 6);

    this.dom.cfgCustomDirectives.value = c.customDirectives || '';

    this.dom.constraintsModal.classList.remove('hidden');

  }



  async saveOperationalConstraints() {
    this.state.constraints.nightHeadcount = this._resolveConstraintThreshold(this.dom.cfgNightHeadcount.value, 1);
    this.state.constraints.fsMin = this._resolveConstraintThreshold(this.dom.cfgFsMin.value, 1);
    this.state.constraints.ssMin = this._resolveConstraintThreshold(this.dom.cfgSsMin.value, 1);
    this.state.constraints.daytimeOverlapMin = this._resolveConstraintThreshold(this.dom.cfgDaytimeOverlap.value, 3);
    this.state.constraints.postNightRestDays = this._resolveConstraintThreshold(this.dom.cfgPostNightRest.value, 2);
    this.state.constraints.maxConsecutiveDays = this._resolveConstraintThreshold(this.dom.cfgMaxConsecutive.value, 6);
    this.state.constraints.customDirectives = this.dom.cfgCustomDirectives.value.trim();

    this.saveConstraints();
    this.updateActiveRulesBanner();
    this.renderDailyCoverage();
    this.runRuleAudit();
    this.dom.constraintsModal.classList.add('hidden');

    try {
      const res = await this.atlasService.saveConstraints(this.state.constraints);
      if (res && res.success) {
        this.showToast('Operational policies saved & synced to Database!');
      } else {
        this.showToast((res && res.message) || 'Saved locally, backend sync warning', 'error');
      }
    } catch (e) {
      console.warn('Failed to dispatch constraints sync:', e);
      this.showToast('Policies saved locally (offline)', 'warning');
    }
  }



  // --- MODAL 3: Swaps & Absences Ledger (Module D) ---

  openSwapsModal() {
    if (!this.dom.swapsModal) return;
    this.populateSwapsDropdowns();
    this.renderMutualSwapsList();
    this.renderAbsenceRequestsList();
    this.switchSwapsTab('tabMutual');
    this.dom.swapsModal.classList.remove('hidden');
  }



  switchSwapsTab(tabId) {

    if (tabId === 'tabMutual') {

      this.dom.tabMutual.classList.remove('hidden');

      this.dom.tabSmart.classList.add('hidden');

      this.dom.tabBtnMutualSwaps.className = 'px-4 py-2.5 border-b-2 border-amber-600 text-amber-700 font-bold flex items-center gap-1.5';

      this.dom.tabBtnSmartAbsences.className = 'px-4 py-2.5 border-b-2 border-transparent hover:text-slate-900 flex items-center gap-1.5';

    } else {

      this.dom.tabMutual.classList.add('hidden');

      this.dom.tabSmart.classList.remove('hidden');

      this.dom.tabBtnMutualSwaps.className = 'px-4 py-2.5 border-b-2 border-transparent hover:text-slate-900 flex items-center gap-1.5';

      this.dom.tabBtnSmartAbsences.className = 'px-4 py-2.5 border-b-2 border-purple-600 text-purple-700 font-bold flex items-center gap-1.5';

    }

  }



  populateSwapsDropdowns() {

    const selA = this.dom.mutSwapEngA;

    const selB = this.dom.mutSwapEngB;

    const selReq = this.dom.absReqEngineer;



    const activeEngs = this.state.engineersList.filter(e => e.status !== 'Resigned');



    selA.innerHTML = activeEngs.map(e => `<option value="${e.name}">${e.name}</option>`).join('');

    selB.innerHTML = activeEngs.map(e => `<option value="${e.name}">${e.name}</option>`).join('');

    selReq.innerHTML = activeEngs.map(e => `<option value="${e.id}">${e.name}</option>`).join('');



    if (selB.options && selB.options.length > 1) selB.selectedIndex = 1;

    this.dom.mutSwapDay1.max = this.state.totalDays;

    this.dom.mutSwapDay2.max = this.state.totalDays;

    this.dom.absReqDay.max = this.state.totalDays;

  }



  handleAddMutualSwap() {

    const day1 = parseInt(this.dom.mutSwapDay1.value, 10);

    const engA = this.dom.mutSwapEngA.value;

    const engB = this.dom.mutSwapEngB.value;

    const day2 = parseInt(this.dom.mutSwapDay2.value, 10);



    if (engA === engB) {

      alert('Engineer A and Engineer B must be different individuals.');

      return;

    }



    const codeForA = getEngineerSwapCode(engB, this.state.engineersList);

    const codeForB = getEngineerSwapCode(engA, this.state.engineersList);



    const swapObj = {

      id: `swap_${Date.now()}`,

      day1,

      engineer_a: engA,

      engineer_b: engB,

      day2,

      shift1: codeForA,

      shift2: codeForB

    };



    this.state.manualSwaps.push(swapObj);

    this.saveManualSwaps();



    // Lock cells in grid

    if (!this.state.lockedCells[engA]) this.state.lockedCells[engA] = {};

    if (!this.state.lockedCells[engB]) this.state.lockedCells[engB] = {};

    this.state.lockedCells[engA][day1] = true;

    this.state.lockedCells[engB][day1] = true;

    this.state.lockedCells[engA][day2] = true;

    this.state.lockedCells[engB][day2] = true;

    this.saveLockedCells();



    // Directly assign swap codes to grid if viewing this period

    const idxA = this.state.gridRoster.findIndex(e => e.name === engA);

    const idxB = this.state.gridRoster.findIndex(e => e.name === engB);

    if (idxA !== -1 && day1 >= 1 && day1 <= this.state.totalDays) {

      this.state.gridRoster[idxA].shifts[day1 - 1] = codeForA;

    }

    if (idxB !== -1 && day2 >= 1 && day2 <= this.state.totalDays) {

      this.state.gridRoster[idxB].shifts[day2 - 1] = codeForB;

    }

    this.saveCurrentGridRoster();



    this.renderMutualSwapsList();

    this.renderRoster();

    this.showToast(`Mutual swap registered: ${engA} [${codeForA}] & ${engB} [${codeForB}]`);

  }



  renderMutualSwapsList() {

    const container = this.dom.mutualSwapsList;

    if (this.state.manualSwaps.length === 0) {

      container.innerHTML = '<span class="text-slate-400 italic">No mutual swaps registered.</span>';

      return;

    }



    container.innerHTML = this.state.manualSwaps.map((sw, idx) => `

      <div class="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between text-amber-900 text-xs">

        <div>

          <strong>🔒 Day ${sw.day1}:</strong> ${sw.engineer_a} receives <code>${sw.shift1}</code> (covered by ${sw.engineer_b})<br>

          <strong>🔒 Day ${sw.day2}:</strong> ${sw.engineer_b} receives <code>${sw.shift2}</code> (covered by ${sw.engineer_a})

        </div>

        <button class="text-amber-700 hover:text-amber-900 font-black p-1 text-sm" onclick="window.rosterApp.removeMutualSwap(${idx})">✕</button>

      </div>

    `).join('');

  }



  removeMutualSwap(idx) {

    this.state.manualSwaps.splice(idx, 1);

    this.saveManualSwaps();

    this.renderMutualSwapsList();

    this.showToast('Mutual swap removed.');

  }



  handleAddAbsenceRequest() {

    const engId = this.dom.absReqEngineer.value;

    const eng = this.state.engineersList.find(e => e.id === engId);

    const day = parseInt(this.dom.absReqDay.value, 10);



    if (!eng || !day) return;



    this.state.absenceRequests.push({

      id: `abs_${Date.now()}`,

      engineer_id: eng.id,

      engineer_name: eng.name,

      day: day,

      reason: 'Unscheduled absence'

    });



    this.saveAbsenceRequests();

    this.renderAbsenceRequestsList();

    this.showToast(`Submitted absence request for ${eng.name} on Day ${day} for AI arbitration.`);

  }



  renderAbsenceRequestsList() {

    const container = this.dom.absenceRequestsList;

    if (this.state.absenceRequests.length === 0) {

      container.innerHTML = '<span class="text-slate-400 italic">No absence requests registered.</span>';

      return;

    }



    container.innerHTML = this.state.absenceRequests.map((req, idx) => `

      <div class="p-2.5 bg-purple-50 border border-purple-200 rounded-lg flex items-center justify-between text-purple-900 text-xs">

        <div>

          <span>✨ Day ${req.day}: <strong>${req.engineer_name}</strong></span>

          <span class="text-[11px] text-purple-600 block">AI will arbitrate reciprocal swap with eligible peer before applying Leave (L)</span>

        </div>

        <button class="text-purple-700 hover:text-purple-900 font-black p-1 text-sm" onclick="window.rosterApp.removeAbsenceRequest(${idx})">✕</button>

      </div>

    `).join('');

  }



  removeAbsenceRequest(idx) {

    this.state.absenceRequests.splice(idx, 1);

    this.saveAbsenceRequests();

    this.renderAbsenceRequestsList();

    this.showToast('Absence request removed.');

  }



  // --- MODAL: Shift Roster Generator (Night Shift & Baseline) ---
  openShiftGeneratorModal() {
    if (this.shiftGenerator) {
      this.shiftGenerator.openModal();
    }
  }

  // --- MODAL 4: Gemini AI Smart Roster Assistant ---

  openAiModal() {

    if (this.aiAssistant) {

      this.aiAssistant.openPanel();

      return;

    }

    let targetYear = this.state.currentYear;
    let targetMonth = this.state.currentMonth;
    const targetPeriodKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
    const totalDays = daysInMonth(targetYear, targetMonth);

    this.dom.aiModalPeriodLabel.textContent = monthLabel(targetPeriodKey, 'withDays');



    const activeEngs = this.aiEngine.getActiveEngineersForPeriod(this.state.engineersList, targetYear, targetMonth);

    this.dom.aiActiveEngineersCount.textContent = activeEngs.length;



    this.dom.aiProgressBox.classList.add('hidden');

    this.dom.aiScorecard.classList.add('hidden');

    this.dom.btnApplyAiDraft.classList.add('hidden');

    this.dom.aiModal.classList.remove('hidden');

  }



  async runAiGeneration() {

    let targetYear = this.state.currentYear;

    let targetMonth = this.state.currentMonth;

    if (targetYear === 2026 && targetMonth === 10) {

      targetMonth = 11;

    }



    this.dom.aiProgressBox.classList.remove('hidden');

    this.dom.aiProgressText.textContent = 'Checking active engineers & operational constraints...';

    this.dom.aiScorecard.classList.add('hidden');

    this.dom.btnApplyAiDraft.classList.add('hidden');



    try {

      const result = await this.aiEngine.generateRosterWithGemini({

        year: targetYear,

        month: targetMonth,

        engineers: this.state.engineersList,

        constraints: this.state.constraints,

        manualSwaps: this.state.manualSwaps,

        absenceRequests: this.state.absenceRequests,

        onProgress: (msg) => {

          this.dom.aiProgressText.textContent = msg;

        }

      });



      this.dom.aiProgressBox.classList.add('hidden');



      if (result && result.success) {

        this.state.generatedDraft = result;

        this.dom.aiScorecard.classList.remove('hidden');

        this.dom.aiScoreBadge.textContent = `${result.compliance_summary.score}% Score`;

        this.dom.aiNightCov.textContent = `${result.compliance_summary.audit.nightScore}%`;

        this.dom.aiFatigueViolations.textContent = result.compliance_summary.audit.fatigueViolations.length;

        this.dom.aiEngineLabel.textContent = result.source === 'gemini_api' ? 'Gemini 1.5' : 'Smart Swap Engine';



        // Render AI-Arbitrated Swaps

        const swapsBox = this.dom.aiArbitratedSwapsBox;

        const swapsList = this.dom.aiArbitratedSwapsList;

        if (result.ai_arbitrated_swaps && result.ai_arbitrated_swaps.length > 0) {

          swapsBox.classList.remove('hidden');

          swapsList.innerHTML = result.ai_arbitrated_swaps.map(s => `

            <div class="p-2 bg-white rounded border border-purple-200">

              <span class="font-bold text-purple-900">${s.requester_id || 'Engineer'} off on ${s.swap_date}</span>

              <span>covered by <strong>${s.covered_by_id || 'Peer'}</strong>; payback: ${s.reswap_date || 'later'}.</span>

              <div class="text-[10px] text-slate-500 italic mt-0.5">${s.reasoning || 'Swap-First compliance priority over Leave'}</div>

            </div>

          `).join('');

        } else {

          swapsBox.classList.add('hidden');

        }



        this.dom.btnApplyAiDraft.classList.remove('hidden');

        this.showToast('Gemini AI Smart Roster generated successfully!');

      }

    } catch (err) {

      this.dom.aiProgressBox.classList.add('hidden');

      alert('Error generating roster: ' + err.message);

    }

  }



  applyAiDraft() {

    if (!this.state.generatedDraft) return;

    const { year, month, totalDays, engineers, ai_arbitrated_swaps } = this.state.generatedDraft;



    this.state.currentYear = year;

    this.state.currentMonth = month;

    this.state.totalDays = totalDays;



    this.state.gridRoster = this.sortGridRosterByWeekOffs(engineers.map(e => {

      const meta = this.state.engineersList.find(x => x.name === e.name) || {};

      return {

        ...e,

        status: meta.status || 'Active',

        role: meta.role || 'engineer',

        default_weekly_offs: meta.default_weekly_offs || e.default_weekly_offs || ['Saturday', 'Sunday']

      };

    }));



    // Apply locked cells from mutual swaps & leaves

    this.state.lockedCells = {};

    this.state.manualSwaps.forEach(sw => {

      if (!this.state.lockedCells[sw.engineer_a]) this.state.lockedCells[sw.engineer_a] = {};

      if (!this.state.lockedCells[sw.engineer_b]) this.state.lockedCells[sw.engineer_b] = {};

      this.state.lockedCells[sw.engineer_a][sw.day1] = true;

      this.state.lockedCells[sw.engineer_b][sw.day1] = true;

      this.state.lockedCells[sw.engineer_a][sw.day2] = true;

      this.state.lockedCells[sw.engineer_b][sw.day2] = true;

    });



    if (ai_arbitrated_swaps) {

      ai_arbitrated_swaps.forEach(s => {

        const d1 = parseInt(s.swap_date.split('-')[2] || s.swap_date, 10);

        const reqName = this.state.engineersList.find(x => x.id === s.requester_id)?.name || s.requester_id;

        const covName = this.state.engineersList.find(x => x.id === s.covered_by_id)?.name || s.covered_by_id;

        if (reqName && d1) {

          if (!this.state.lockedCells[reqName]) this.state.lockedCells[reqName] = {};

          this.state.lockedCells[reqName][d1] = true;

        }

        if (covName && d1) {

          if (!this.state.lockedCells[covName]) this.state.lockedCells[covName] = {};

          this.state.lockedCells[covName][d1] = true;

        }

      });

    }



    this.saveLockedCells();

    this.saveCurrentGridRoster();



    // Update select element

    const val = `${year}-${String(month).padStart(2, '0')}`;
    let opt = Array.from(this.dom.monthSelect.options).find(o => o.value === val);
    if (!opt) {
      opt = new Option(monthLabel(val, 'select'), val);
      this.dom.monthSelect.add(opt);
    }
    this.dom.monthSelect.value = val;



    this.renderHeaders();

    this.renderRoster();

    this.dom.aiModal.classList.add('hidden');

    this.atlasService.notifyStatusChange('draft');

    this.showToast(`Applied generated roster for ${val}!`);

  }



  // --- Period Selector Change ---

  navigateMonth(delta) {

    if (!this.dom.monthSelect) return;

    const curIdx = this.dom.monthSelect.selectedIndex;

    const newIdx = curIdx + delta;

    if (newIdx >= 0 && newIdx < this.dom.monthSelect.options.length) {

      this.dom.monthSelect.selectedIndex = newIdx;

      this.handlePeriodChange();

    }

  }



  async handlePeriodChange() {

    const val = this.dom.monthSelect.value;

    const [yStr, mStr] = val.split('-');

    const year = parseInt(yStr, 10);

    const month = parseInt(mStr, 10);

    const targetDays = new Date(year, month, 0).getDate();
    if (this.dom.rosterTableBody) {
      setBusy(this.dom.rosterTableBody, true);
      const rowCount = Math.max(5, Math.min(12, (this.state.gridRoster && this.state.gridRoster.length) || 7));
      this.dom.rosterTableBody.innerHTML = renderRosterMatrixSkeleton(rowCount, targetDays);
    }

    try {
      await this.loadGridRosterForPeriod(year, month);
    } finally {
      this.renderHeaders();
      this.renderRoster();
    }

    this.refreshSwapCarryCache(val).catch(() => {});
    this.showToast(`Switched view to ${val}`);

  }



  async clearMonthGrid(targetYear = this.state.currentYear, targetMonth = this.state.currentMonth) {

    if (this.state.currentYear !== targetYear || this.state.currentMonth !== targetMonth) {

      this.state.currentYear = targetYear;

      this.state.currentMonth = targetMonth;

      if (this.dom.monthSelect) {

        this.dom.monthSelect.value = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;

      }

      await this.loadGridRosterForPeriod(targetYear, targetMonth);

    }



    const totalDays = this.state.totalDays || new Date(targetYear, targetMonth, 0).getDate();



    // Reset all shift codes in the active roster to empty string

    this.state.gridRoster.forEach(eng => {

      eng.shifts = new Array(totalDays).fill('');

    });



    // Clear locked cells for this period

    this.state.lockedCells = {};

    this.saveLockedCells();



    // Persist to localStorage & mark status

    const monthKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;

    this.markMonthAsImportedOrGenerated(monthKey);

    this.saveCurrentGridRoster();



    // Re-render UI

    this.renderHeaders();

    this.renderRoster();

    this.runRuleAudit();

    this.updateActiveRulesBanner();

    this.atlasService.notifyStatusChange('unsaved');
    const targetKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
    this.showToast(`Cleared entire grid for ${monthLabel(targetKey, 'long')}!`);



    return {

      year: targetYear,

      month: targetMonth,

      monthName: monthLabel(targetKey, 'long'),

      totalDays,

      engineerCount: this.state.gridRoster.length

    };

  }



  // --- Export Modal & Options (Month Grid & AppSheet Master Data) ---

  openExportModal() {

    if (!this.dom.exportModal) {

      this.dom.exportModal = document.getElementById('exportModal');

    }

    if (!this.dom.exportModal) {

      console.warn('[RosterX] exportModal not found in DOM, exporting Month Grid directly');

      return this.exportToMonthGrid();

    }

    const exportKey = `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
    if (this.dom.exportModalPeriodLabel) {
      this.dom.exportModalPeriodLabel.textContent = `Period: ${monthLabel(exportKey, 'withDays')}`;
    }

    this.dom.exportModal.classList.remove('hidden');

    this.dom.exportModal.style.display = 'flex';

  }



  closeExportModal() {

    if (this.dom.exportModal) {

      this.dom.exportModal.classList.add('hidden');

      this.dom.exportModal.style.display = 'none';

    }

  }



  async exportToMonthGrid() {

    try {

      this.showToast('Generating styled Month Grid spreadsheet...');

      const s = window.ExcelService || ExcelService;

      await s.exportRosterToExcel(

        this.state.gridRoster,

        this.state.currentYear,

        this.state.currentMonth,

        this.state.totalDays,

        this.state.constraints

      );

      this.closeExportModal();

      this.showToast('Month Grid exported (.xlsx)');

    } catch (err) {

      alert('Error exporting Month Grid: ' + err.message);

    }

  }



  async exportToAppSheet() {

    try {

      this.showToast('Generating AppSheet Master Data spreadsheet...');

      const s = window.ExcelService || ExcelService;

      await s.exportRosterToAppSheet(

        this.state.gridRoster,

        this.state.currentYear,

        this.state.currentMonth,

        this.state.totalDays,

        this.state.manualSwaps,

        this.state.engineersList

      );

      this.closeExportModal();

      this.showToast('AppSheet Master Data exported (.xlsx)');

    } catch (err) {

      alert('Error exporting AppSheet data: ' + err.message);

    }

  }



  async exportToMonthGridPng() {

    try {

      this.showToast('Rendering HD Month Grid image (PNG)...');

      const s = window.ExcelService || ExcelService;

      await s.exportMonthGridToPng(

        this.state.gridRoster,

        this.state.currentYear,

        this.state.currentMonth,

        this.state.totalDays,

        this.state.constraints

      );

      this.closeExportModal();

      this.showToast('HD Month Grid image exported (.png)');

    } catch (err) {

      alert('Error exporting PNG image: ' + err.message);

    }

  }



  async exportToExcel() {

    return this.exportToMonthGrid();

  }



  // --- Excel Import Modal & File Processing ---

  getImportSelectedPeriod() {

    if (this.dom.importTargetMonthInput && this.dom.importTargetMonthInput.value) {

      return this.dom.importTargetMonthInput.value;

    }

    if (this.dom.importTargetMonthSelect && this.dom.importTargetMonthSelect.value) {

      return this.dom.importTargetMonthSelect.value;

    }

    return `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;

  }



  openImportModal() {

    if (!this.dom.importModal) {

      this.dom.importModal = document.getElementById('importModal');

    }

    if (!this.dom.importModal) {

      console.error('[RosterX] importModal not found in DOM');

      return;

    }



    const curVal = `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
    if (this.dom.importTargetMonthInput) {
      this.dom.importTargetMonthInput.value = curVal;
    }
    if (this.dom.importTargetMonthSelect) {
      populatePeriodSelect(this.dom.importTargetMonthSelect, { back: 3, forward: 12, selectedKey: curVal, style: 'select' });
      this.dom.importTargetMonthSelect.value = curVal;
    }

    this.updateImportModalPeriodLabel();
    this.renderImportEngineerTags();
    this.clearImportFile();

    this.dom.importModal.classList.remove('hidden');
    this.dom.importModal.style.display = 'flex';
  }

  updateImportModalPeriodLabel() {
    const val = this.getImportSelectedPeriod();
    if (this.dom.importModalPeriodLabel) {
      this.dom.importModalPeriodLabel.textContent = monthLabel(val, 'withDays');
    }
  }



  renderImportEngineerTags() {
    if (!this.dom.importEngineerTagsContainer) return;

    const targetPeriod = this.getImportSelectedPeriod();
    const [yStr, mStr] = (targetPeriod || '').split('-');
    const tYear = parseInt(yStr, 10) || this.state.currentYear;
    const tMonth = (parseInt(mStr, 10) || (this.state.currentMonth + 1)) - 1;

    const activeEngineers = this.sortEngineersByWeekOffs(
      this.state.engineersList.filter(e => !this.isLeadershipAccount(e) && !this.isEngineerResignedForPeriod(e, tYear, tMonth) && e.include_in_roster !== false)
    );

    if (this.dom.importActiveEngCount) {
      this.dom.importActiveEngCount.textContent = activeEngineers.length;
    }



    this.dom.importEngineerTagsContainer.innerHTML = activeEngineers.map(e => `

      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold bg-white text-slate-800 border border-slate-200 shadow-2xs group hover:border-slate-300 transition">

        <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block"></span>

        <span>${e.name}</span>

        <button type="button" title="Exclude from Import (Mark Resigned)" onclick="window.rosterApp.toggleEngineerFromImport('${e.id}')" class="text-slate-400 hover:text-red-600 transition ml-1 p-0.5 rounded cursor-pointer">

          <i class="ph ph-x-circle text-xs"></i>

        </button>

      </span>

    `).join('');

  }



  toggleEngineerFromImport(engId) {

    const eng = this.state.engineersList.find(e => e.id === engId);

    if (!eng) return;

    eng.status = 'Resigned';

    eng.resignation_date = new Date().toISOString().split('T')[0];



    const isComingMonth = (this.state.currentYear > 2026 || (this.state.currentYear === 2026 && this.state.currentMonth > 10));

    if (isComingMonth) {

      this.state.gridRoster = this.state.gridRoster.filter(e => e.name !== eng.name && e.id !== eng.id);

      this.saveCurrentGridRoster();

      this.renderHeaders();

      this.renderRoster();

      this.runRuleAudit();

    }



    this.saveEngineersList();

    this.updateTeamBadge();

    this.renderTeamTable();

    this.renderImportEngineerTags();

    this.showToast(`${eng.name} marked as Resigned (excluded from template and coming months).`);

  }



  // --- Autocomplete & Configured Engineer Suggestion Engine for Import Modal ---

  renderImportEngineerSuggestions(query = '') {

    if (!this.dom.importEngineerSuggestions) return;

    const term = (query || '').trim().toUpperCase();

    const allConfigured = this.state.engineersList || [];



    let filtered = allConfigured;

    if (term) {

      filtered = allConfigured.filter(e => {

        const name = (e.name || '').toUpperCase();

        const fullName = (e.full_name || '').toUpperCase();

        const username = (e.username || '').toUpperCase();

        return name.includes(term) || fullName.includes(term) || username.includes(term);

      });

    } else {

      // If empty query, prioritize engineers who are currently excluded (Resigned) so they can be easily re-added!

      filtered = [...allConfigured].sort((a, b) => {

        if (a.status === 'Resigned' && b.status !== 'Resigned') return -1;

        if (a.status !== 'Resigned' && b.status === 'Resigned') return 1;

        return a.name.localeCompare(b.name);

      });

    }



    if (filtered.length === 0) {

      this.dom.importEngineerSuggestions.innerHTML = `

        <div class="px-3.5 py-3 text-slate-500 text-xs flex items-center gap-2 bg-amber-50/50">

          <i class="ph ph-warning-circle text-amber-600 text-base shrink-0"></i>

          <div>

            <p class="font-bold text-slate-800">No configured engineer matches "${query.trim()}"</p>

            <p class="text-[11px] text-slate-500">Only configured team engineers can be added to the import roster.</p>

          </div>

        </div>

      `;

      this.dom.importEngineerSuggestions.classList.remove('hidden');

      return;

    }



    const rowsHtml = filtered.map(e => {

      const isAlreadyActive = e.status !== 'Resigned';

      const roleText = (e.role || 'engineer').toUpperCase();

      const offsText = (e.default_weekly_offs || []).join(', ') || 'Sat, Sun';



      return `

        <div data-eng-id="${e.id}" class="suggestion-row flex items-center justify-between px-3.5 py-2 hover:bg-slate-50 transition border-b border-slate-100 last:border-b-0 cursor-pointer ${isAlreadyActive ? 'bg-white' : 'bg-emerald-50/30 hover:bg-emerald-50/70'}">

          <div class="flex items-center gap-2.5">

            <div class="w-6 h-6 rounded-full ${isAlreadyActive ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 text-white'} flex items-center justify-center font-bold text-[10px] shrink-0">

              ${e.name.charAt(0)}

            </div>

            <div>

              <div class="flex items-center gap-1.5">

                <span class="font-bold text-slate-900 leading-tight">${e.name}</span>

                ${e.username ? `<span class="text-[10px] text-slate-400 font-mono">@${e.username}</span>` : ''}

              </div>

              <p class="text-[10px] text-slate-500">${roleText} • Offs: ${offsText}</p>

            </div>

          </div>

          <div>

            ${isAlreadyActive 

              ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200"><i class="ph ph-check"></i> Already in List</span>`

              : `<button type="button" class="btn-add-suggested px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] flex items-center gap-1 shadow-2xs transition cursor-pointer"><i class="ph ph-plus-circle"></i> Add to List</button>`

            }

          </div>

        </div>

      `;

    }).join('');



    this.dom.importEngineerSuggestions.innerHTML = `

      <div class="px-3 py-1 bg-slate-50 border-b border-slate-100 text-[10px] font-bold text-slate-500 uppercase tracking-wider flex justify-between items-center">

        <span>Matching Configured Engineers (${filtered.length})</span>

        <span class="text-[9px] text-slate-400 lowercase">click name to add</span>

      </div>

      <div class="divide-y divide-slate-100">

        ${rowsHtml}

      </div>

    `;



    this.dom.importEngineerSuggestions.querySelectorAll('.suggestion-row').forEach(row => {

      row.addEventListener('click', () => {

        const engId = row.dataset.engId;

        this.addConfiguredEngineerToImport(engId);

      });

    });



    this.dom.importEngineerSuggestions.classList.remove('hidden');

  }



  closeImportEngineerSuggestions() {

    if (this.dom.importEngineerSuggestions) {

      this.dom.importEngineerSuggestions.classList.add('hidden');

    }

  }



  addConfiguredEngineerToImport(engId) {

    if (!engId) return;

    const eng = this.state.engineersList.find(e => e.id === engId || e.name.toUpperCase() === engId.toUpperCase());

    if (!eng) {

      this.showToast('⚠️ Selected engineer is not in the configured team list.');

      return;

    }



    if (eng.status === 'Resigned') {

      eng.status = 'Active';

      eng.resignation_date = null;



      const isComingMonth = (this.state.currentYear > 2026 || (this.state.currentYear === 2026 && this.state.currentMonth > 10));

      if (isComingMonth && !this.state.gridRoster.some(r => r.name === eng.name || r.id === eng.id)) {

        this.state.gridRoster.push({

          id: eng.id,

          name: eng.name,

          shifts: new Array(this.state.totalDays).fill('EMPTY'),

          status: 'Active',

          role: eng.role || 'engineer',

          default_weekly_offs: eng.default_weekly_offs || ['Saturday', 'Sunday']

        });

        this.state.gridRoster = this.sortGridRosterByWeekOffs(this.state.gridRoster);

        this.saveCurrentGridRoster();

        this.renderHeaders();

        this.renderRoster();

        this.runRuleAudit();

      }



      this.saveEngineersList();

      this.updateTeamBadge();

      this.renderTeamTable();

      this.renderImportEngineerTags();

      this.showToast(`✅ Added ${eng.name} to active import list!`);

    } else {

      this.showToast(`ℹ️ ${eng.name} is already in the active import list.`);

    }



    if (this.dom.importEngineerInput) {

      this.dom.importEngineerInput.value = '';

    }

    if (this.dom.btnClearImportEngineerInput) {

      this.dom.btnClearImportEngineerInput.classList.add('hidden');

    }

    this.closeImportEngineerSuggestions();

  }



  handleAddImportEngineer() {

    const input = this.dom.importEngineerInput;

    if (!input) return;

    const rawVal = input.value.trim();

    if (!rawVal) return;

    const clean = rawVal.toUpperCase();



    // 1. Exact match on name, full_name, username, or id

    let eng = this.state.engineersList.find(e => 

      e.name.trim().toUpperCase() === clean || 

      (e.full_name && e.full_name.trim().toUpperCase() === clean) ||

      (e.username && e.username.trim().toUpperCase() === clean) ||

      e.id === rawVal

    );



    // 2. Partial match if unambiguous

    if (!eng) {

      const partials = this.state.engineersList.filter(e => 

        e.name.toUpperCase().includes(clean) || 

        (e.full_name && e.full_name.toUpperCase().includes(clean))

      );

      if (partials.length === 1) {

        eng = partials[0];

      }

    }



    // 3. Strict guard: If NOT in configured engineers, REJECT!

    if (!eng) {

      this.showToast(`⚠️ "${rawVal}" is not in the configured engineer list. Only configured engineers can be added.`);

      this.renderImportEngineerSuggestions(rawVal);

      return;

    }



    // 4. Add the configured engineer

    this.addConfiguredEngineerToImport(eng.id);

  }





  closeImportModal() {

    if (!this.dom.importModal) {

      this.dom.importModal = document.getElementById('importModal');

    }

    if (!this.dom.importModal) return;

    this.dom.importModal.classList.add('hidden');

    this.dom.importModal.style.display = 'none';

    this.clearImportFile();

    if (this.dom.importEngineerInput) this.dom.importEngineerInput.value = '';

    if (this.dom.btnClearImportEngineerInput) this.dom.btnClearImportEngineerInput.classList.add('hidden');

    this.closeImportEngineerSuggestions();

  }



  async downloadSampleTemplate() {

    try {

      this.showToast('Generating blank sample template with active engineers...');

      const s = window.ExcelService || ExcelService;

      if (!s || typeof s.downloadSampleTemplate !== 'function') {

        throw new Error('ExcelService is still initializing. Please try again.');

      }



      const val = this.getImportSelectedPeriod();

      const [yStr, mStr] = val.split('-');

      const targetYear = parseInt(yStr, 10);

      const targetMonth = parseInt(mStr, 10);



      // Exclude Admin, Manager, and Resigned engineers for target period
      const activeOnly = this.state.engineersList.filter(e => !this.isLeadershipAccount(e) && !this.isEngineerResignedForPeriod(e, targetYear, targetMonth - 1) && e.include_in_roster !== false);



      await s.downloadSampleTemplate(

        targetYear,

        targetMonth,

        activeOnly,

        this.state.constraints

      );



      this.showToast(`Blank template downloaded for ${monthLabel(`${targetYear}-${String(targetMonth).padStart(2, '0')}`, 'code')} (${activeOnly.length} active engineers)`);

    } catch (err) {

      alert('Error generating template: ' + err.message);

    }

  }



  async handleExcelFileSelected(file) {

    if (!file) return;



    const fileName = file.name;

    const ext = fileName.slice((fileName.lastIndexOf(".") - 1 >>> 0) + 2).toLowerCase();

    if (!['xlsx', 'xls'].includes(ext)) {

      alert('Please upload a valid Excel spreadsheet file (.xlsx or .xls).');

      return;

    }



    // Update file info display

    if (this.dom.selectedFileName) this.dom.selectedFileName.textContent = fileName;

    if (this.dom.selectedFileSize) {

      const sizeKb = (file.size / 1024).toFixed(1);

      this.dom.selectedFileSize.textContent = `${sizeKb} KB`;

    }

    if (this.dom.dropZone) this.dom.dropZone.classList.add('hidden');

    if (this.dom.selectedFileInfo) this.dom.selectedFileInfo.classList.remove('hidden');



    try {

      this.showToast('Reading and validating Excel spreadsheet...');



      const val = this.getImportSelectedPeriod();

      const [yStr, mStr] = val.split('-');

      const targetYear = parseInt(yStr, 10);

      const targetMonth = parseInt(mStr, 10);

      const targetTotalDays = new Date(targetYear, targetMonth, 0).getDate();



      const parsed = await ExcelService.parseExcelRoster(file, targetTotalDays, this.state.engineersList);



      // Filter out Admin, Manager, and Resigned engineers from the imported draft
      const filteredEngineers = parsed.engineers.filter(importedEng => {
        const meta = this.state.engineersList.find(e => e.name.toUpperCase() === importedEng.name.toUpperCase() || (e.username && e.username.toLowerCase() === (importedEng.username || '').toLowerCase()));
        if (this.isLeadershipAccount(meta || importedEng)) return false;
        if (this.isEngineerResignedForPeriod(meta || importedEng, targetYear, targetMonth - 1)) return false;
        return true;
      });



      this.state.importedExcelDraft = filteredEngineers;

      parsed.engineers = filteredEngineers;



      this.renderImportPreview(parsed);

      if (this.dom.btnApplyImportedRoster) this.dom.btnApplyImportedRoster.disabled = false;

      this.showToast(`Excel parsed: ${filteredEngineers.length} active engineers`);

    } catch (err) {

      alert('Failed to parse Excel file: ' + err.message);

      this.clearImportFile();

    }

  }



  renderImportPreview(parsed) {

    if (!this.dom.importPreviewBox) return;



    this.dom.previewEngCount.textContent = parsed.engineers.length;

    this.dom.previewDaysCount.textContent = parsed.detectedDays;

    this.dom.previewStatus.textContent = 'Verified';



    // Warnings

    if (parsed.warnings && parsed.warnings.length > 0) {

      this.dom.importWarningsList.innerHTML = parsed.warnings.map(w => `<li>${w}</li>`).join('');

      this.dom.importWarningsBox.classList.remove('hidden');

    } else {

      this.dom.importWarningsBox.classList.add('hidden');

    }



    // Mini Table Preview (show up to 6 engineers and first 12 days)

    const maxPreviewDays = Math.min(this.state.totalDays, 12);

    let headHtml = '<tr><th class="p-1.5 text-left border-r border-slate-200">Engineer</th>';

    for (let d = 1; d <= maxPreviewDays; d++) {

      headHtml += `<th class="p-1 border-r border-slate-200">${d}</th>`;

    }

    if (this.state.totalDays > maxPreviewDays) {

      headHtml += '<th class="p-1">...</th>';

    }

    headHtml += '</tr>';

    this.dom.previewTableHead.innerHTML = headHtml;



    let bodyHtml = '';

    const sampleEngs = parsed.engineers.slice(0, 6);

    sampleEngs.forEach(eng => {

      bodyHtml += `<tr><td class="p-1.5 text-left font-bold border-r border-slate-200">${eng.name}</td>`;

      for (let d = 0; d < maxPreviewDays; d++) {

        const code = eng.shifts[d] || '';

        const isOff = code === 'OFF' || (code && code.startsWith('SW'));

        const isNs = code === 'NS';

        const isBlank = !code;

        const bg = isBlank ? 'bg-slate-50 text-slate-400' : isNs ? 'bg-slate-200 text-slate-800' : isOff ? 'bg-yellow-50 text-yellow-800' : 'bg-emerald-50 text-emerald-800';

        bodyHtml += `<td class="p-1 border-r border-slate-100 ${bg}">${code}</td>`;

      }

      if (this.state.totalDays > maxPreviewDays) {

        bodyHtml += '<td class="p-1 text-slate-400">...</td>';

      }

      bodyHtml += '</tr>';

    });

    this.dom.previewTableBody.innerHTML = bodyHtml;



    this.dom.importPreviewBox.classList.remove('hidden');

  }



  clearImportFile() {

    this.state.importedExcelDraft = null;

    if (this.dom.excelFileInput) this.dom.excelFileInput.value = '';

    if (this.dom.dropZone) this.dom.dropZone.classList.remove('hidden');

    if (this.dom.selectedFileInfo) this.dom.selectedFileInfo.classList.add('hidden');

    if (this.dom.importPreviewBox) this.dom.importPreviewBox.classList.add('hidden');

    if (this.dom.btnApplyImportedRoster) this.dom.btnApplyImportedRoster.disabled = true;

  }



  applyImportedRoster() {

    if (!this.state.importedExcelDraft || this.state.importedExcelDraft.length === 0) {

      alert('No imported data available to apply.');

      return;

    }



    const val = this.getImportSelectedPeriod();

    const [yStr, mStr] = val.split('-');

    const targetYear = parseInt(yStr, 10);

    const targetMonth = parseInt(mStr, 10);



    // Filter out Resigned engineers and sort by Weekoffs Day Order

    const activeImportedRows = this.sortGridRosterByWeekOffs(

      this.state.importedExcelDraft.filter(imported => {

        const def = this.state.engineersList.find(x => x.name.toUpperCase() === imported.name.toUpperCase()) || {};

        return def.status !== 'Resigned';

      }).map(imported => {

        const def = this.state.engineersList.find(x => x.name.toUpperCase() === imported.name.toUpperCase()) || {};

        return {

          id: imported.id || def.id || `eng_${imported.name.toLowerCase().replace(/[\s\W]+/g, '_')}`,

          name: imported.name,

          shifts: [...imported.shifts],

          status: 'Active',

          role: def.role || 'engineer',

          default_weekly_offs: def.default_weekly_offs || ['Saturday', 'Sunday']

        };

      })

    );



    // Save under the target month cache key

    const monthKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;

    this.markMonthAsImportedOrGenerated(monthKey);

    const cacheKey = `${STORAGE_KEYS.GRID_ROSTER_PREFIX}${targetYear}_${String(targetMonth).padStart(2, '0')}`;

    if (typeof localStorage !== 'undefined') {

      localStorage.setItem(cacheKey, JSON.stringify(activeImportedRows));

    }



    // If currently viewing the target period, refresh view immediately

    if (this.state.currentYear === targetYear && this.state.currentMonth === targetMonth) {

      this.state.gridRoster = activeImportedRows;

      this.renderHeaders();

      this.renderRoster();

      this.runRuleAudit();

    } else {

      // Switch view to imported month

      this.dom.monthSelect.value = val;

      this.handlePeriodChange();

    }



    this.showToast(`Roster for ${monthLabel(`${targetYear}-${String(targetMonth).padStart(2, '0')}`, 'upper')} imported from Excel!`);

    this.closeImportModal();

  }



  // --- MongoDB Atlas Direct Save & Publish ---

  updateRosterStatusBadge() {
    const badge = this.dom.rosterStatusBadge;
    if (!badge) return;
    const status = String(this.state.currentRosterStatus || '').trim().toLowerCase();
    if (status === 'draft') {
      badge.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700';
      badge.innerHTML = `<i class="ph-fill ph-pencil-simple"></i> Draft`;
      badge.title = 'Saved as Draft — hidden from engineers until published';
    } else if (status === 'published') {
      badge.className = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700';
      badge.innerHTML = `<i class="ph-fill ph-check-circle"></i> Published`;
      badge.title = 'Live & visible to all engineers';
    } else {
      badge.className = 'hidden';
    }
  }

  openClearGridModal() {
    if (!this.dom.clearGridConfirmModal) return;
    const val = this.dom.monthSelect ? this.dom.monthSelect.value : `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
    const selectedOption = this.dom.monthSelect?.options[this.dom.monthSelect.selectedIndex];
    const monthText = selectedOption ? selectedOption.text : val;

    let populatedCount = 0;
    let lockedCount = 0;
    const prefix = `${this.state.currentYear}-${this.state.currentMonth}-`;
    (this.state.gridRoster || []).forEach((eng) => {
      const shifts = Array.isArray(eng.shifts) ? eng.shifts : [];
      shifts.forEach((s, dayIdx) => {
        if (s && String(s).trim() !== '') populatedCount++;
        const lockKey = `${prefix}${eng.name}-${dayIdx}`;
        const altLockKey = `${this.state.currentYear}-${this.state.currentMonth}-${eng.username || eng.name}-${dayIdx}`;
        if ((this.state.lockedCells && (this.state.lockedCells[lockKey] || this.state.lockedCells[altLockKey]))) {
          lockedCount++;
        }
      });
    });

    if (this.dom.clearGridPeriodLabel) {
      this.dom.clearGridPeriodLabel.textContent = monthText;
    }
    if (this.dom.clearGridStatsLabel) {
      this.dom.clearGridStatsLabel.textContent = `This will clear up to ${populatedCount} assigned shift cell(s)${lockedCount > 0 ? ` (${lockedCount} locked)` : ''} from ${monthText}.`;
    }

    const defaultRadio = document.querySelector('input[name="clearGridMode"][value="keep_locked"]');
    if (defaultRadio) defaultRadio.checked = true;

    this.dom.clearGridConfirmModal.classList.remove('hidden');
  }

  executeClearGrid(keepLockedAndApproved = true) {
    if (!Array.isArray(this.state.gridRoster)) return;
    this.recordHistorySnapshot(keepLockedAndApproved ? 'Clear Grid (Kept Locked)' : 'Clear Grid (All)');

    let clearedCount = 0;
    let preservedCount = 0;
    const prefix = `${this.state.currentYear}-${this.state.currentMonth}-`;

    this.state.gridRoster.forEach((eng) => {
      if (!Array.isArray(eng.shifts)) eng.shifts = new Array(this.state.totalDays).fill('');
      for (let i = 0; i < this.state.totalDays; i++) {
        const cur = String(eng.shifts[i] ?? '').trim();
        const lockKey1 = `${prefix}${eng.name}-${i}`;
        const lockKey2 = `${prefix}${eng.username || eng.name}-${i}`;
        const lockKey3 = `${this.state.currentYear}-${this.state.currentMonth}_${eng.name}_${i}`;
        const isLocked = Boolean(
          this.state.lockedCells && (this.state.lockedCells[lockKey1] || this.state.lockedCells[lockKey2] || this.state.lockedCells[lockKey3])
        );
        const upper = cur.toUpperCase();
        const isApproved = upper === 'L' || isSwapShift(upper);

        if (keepLockedAndApproved && (isLocked || isApproved)) {
          if (cur) preservedCount++;
          continue;
        }
        if (cur) clearedCount++;
        eng.shifts[i] = '';
        if (!keepLockedAndApproved && this.state.lockedCells) {
          delete this.state.lockedCells[lockKey1];
          delete this.state.lockedCells[lockKey2];
          delete this.state.lockedCells[lockKey3];
        }
      }
    });

    if (this.dom.clearGridConfirmModal) this.dom.clearGridConfirmModal.classList.add('hidden');
    this.saveCurrentGridRoster();
    this.saveLockedCells();
    this.renderRoster();
    if (typeof this.renderDailyCoverage === 'function') this.renderDailyCoverage();
    if (typeof this.runRuleAudit === 'function') this.runRuleAudit();
    this.atlasService.notifyStatusChange('unsaved');
    this.showToast(
      `Cleared ${clearedCount} cell(s)${preservedCount > 0 ? ` (kept ${preservedCount} locked/approved)` : ''} — press Undo (Ctrl+Z) to revert.`
    );
  }

  async saveDraftToAtlas() {
    await this.saveRosterToAtlas('draft');
  }

  async saveAndPublishToAtlas() {
    await this.saveRosterToAtlas('published');
  }

  async saveRosterToAtlas(status = 'published') {
    const normalizedStatus = status === 'draft' ? 'draft' : 'published';
    const val = this.dom.monthSelect.value;

    this.markMonthAsImportedOrGenerated(val);

    const mongoDoc = {
      _id: val,
      month: this.state.currentMonth,
      year: this.state.currentYear,
      status: normalizedStatus,
      engineers: this.state.gridRoster.map(e => ({
        username: String(e.username || '').trim().toLowerCase(),
        engineer_id: e.id || e.username || `eng_${e.name.toLowerCase().replace(/[\s\W]+/g, '')}`,
        name: e.name,
        status: e.status || 'Active',
        role: e.role || 'engineer',
        default_weekly_offs: Array.isArray(e.default_weekly_offs) ? e.default_weekly_offs : undefined,
        shifts: shiftsArrayToMap(e.shifts)
      })),
      metadata: {
        generated_by: this.state.generatedDraft ? 'gemini_ai_engine' : 'admin_manual_editor',
        updated_at: new Date().toISOString(),
        total_engineers: this.state.gridRoster.length,
        compliance_score: (this.state.auditState || {}).score || 100,
        constraints_snapshot: this.state.constraints
      }
    };

    const btn = normalizedStatus === 'draft' ? this.dom.btnSaveDraftDirect : this.dom.btnSaveAtlasDirect;
    const origHtml = btn ? btn.innerHTML : null;
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="ph ph-spinner animate-spin"></i> ${normalizedStatus === 'draft' ? 'Saving...' : 'Publishing...'}`;
    }

    try {
      this.showToast(normalizedStatus === 'draft' ? `Saving ${val} as DRAFT...` : `Publishing ${val} to MongoDB Atlas...`);
      const res = await this.atlasService.saveRoster(mongoDoc);
      if (normalizedStatus === 'published') {
        await this.atlasService.saveEngineers(this.state.engineersList);
      }
      if (res.success) {
        this.state.currentRosterStatus = normalizedStatus;
        this.updateRosterStatusBadge();
        this.atlasService.notifyStatusChange(normalizedStatus === 'draft' ? 'draft' : 'synced');
      }
      this.showToast(res.message || (normalizedStatus === 'draft' ? 'Saved as DRAFT' : 'Synced to Database'));
    } finally {
      if (btn && origHtml !== null) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  }



  // --- Publish Confirmation Dialog ---

  openPublishConfirmation() {

    if (!this.dom.publishConfirmModal) {

      this.saveAndPublishToAtlas();

      return;

    }

    const val = this.dom.monthSelect ? this.dom.monthSelect.value : `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;

    const selectedOption = this.dom.monthSelect?.options[this.dom.monthSelect.selectedIndex];

    const monthText = selectedOption ? selectedOption.text : val;

    if (this.dom.publishConfirmPeriod) this.dom.publishConfirmPeriod.textContent = monthText;

    if (this.dom.publishConfirmEngCount) this.dom.publishConfirmEngCount.textContent = `${this.state.gridRoster.length} Engineers`;

    const warnBox = document.getElementById('publishConfirmBlankWarning');
    const warnTitle = document.getElementById('publishConfirmBlankWarningTitle');
    const warnBody = document.getElementById('publishConfirmBlankWarningBody');
    if (warnBox) {
      let blankCount = 0;
      let affectedEngineers = 0;
      const days = this.state.totalDays || 31;
      (this.state.gridRoster || []).forEach(eng => {
        const shifts = Array.isArray(eng.shifts) ? eng.shifts : [];
        let engBlanks = 0;
        for (let d = 0; d < days; d++) {
          if (!String(shifts[d] ?? '').trim()) engBlanks++;
        }
        if (engBlanks > 0) {
          blankCount += engBlanks;
          affectedEngineers++;
        }
      });
      if (blankCount > 0) {
        if (warnTitle) warnTitle.textContent = `${blankCount} blank cell${blankCount === 1 ? '' : 's'} detected:`;
        if (warnBody) warnBody.textContent = `Across ${affectedEngineers} engineer${affectedEngineers === 1 ? '' : 's'}. Blank cells will remain blank (NOT converted to OFF). Cancel to fill them, or click Confirm & Publish Live to publish as-is.`;
        warnBox.classList.remove('hidden');
      } else {
        warnBox.classList.add('hidden');
      }
    }

    this.dom.publishConfirmModal.classList.remove('hidden');

  }



  // --- Project Recovery Snapshots Modal ---

  formatBackupTimestamp(backup) {
    let dateObj = null;
    if (backup && backup.created_at_epoch !== undefined && backup.created_at_epoch !== null) {
      const ep = Number(backup.created_at_epoch);
      if (Number.isFinite(ep) && ep > 0) dateObj = new Date(ep < 1e12 ? ep * 1000 : ep);
    }
    if (!dateObj && backup && backup.created_at) {
      const d = new Date(backup.created_at);
      if (!Number.isNaN(d.getTime())) dateObj = d;
    }
    if (!dateObj && backup && backup.timestamp) {
      const normalized = String(backup.timestamp).replace(' UTC', 'Z').replace(' ', 'T');
      const d = new Date(normalized);
      if (!Number.isNaN(d.getTime())) dateObj = d;
    }

    if (!dateObj) {
      return {
        formatted: 'Date unavailable',
        relative: '',
        fileStamp: 'snapshot'
      };
    }

    const formatted = dateObj.toLocaleString(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    const diffSec = Math.max(0, Math.floor((Date.now() - dateObj.getTime()) / 1000));
    let relative = 'Just now';
    if (diffSec >= 86400) relative = `${Math.floor(diffSec / 86400)}d ago`;
    else if (diffSec >= 3600) relative = `${Math.floor(diffSec / 3600)}h ago`;
    else if (diffSec >= 60) relative = `${Math.floor(diffSec / 60)}m ago`;

    const pad = (n) => String(n).padStart(2, '0');
    const fileStamp = `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}_${pad(dateObj.getHours())}${pad(dateObj.getMinutes())}`;

    return { formatted, relative, fileStamp };
  }

  showRecoveryListView() {
    this._activeRecoveryPreview = null;
    if (this.dom.recoveryModalDialog) {
      this.dom.recoveryModalDialog.classList.remove('max-w-5xl');
      this.dom.recoveryModalDialog.classList.add('max-w-2xl');
    }
    if (this.dom.recoveryModalTitle) {
      this.dom.recoveryModalTitle.textContent = 'Roster Recovery Snapshots';
    }
    if (this.dom.recoveryListView) this.dom.recoveryListView.classList.remove('hidden');
    if (this.dom.recoveryListFooter) this.dom.recoveryListFooter.classList.remove('hidden');
    if (this.dom.recoveryPreviewPanel) this.dom.recoveryPreviewPanel.classList.add('hidden');
    if (this.dom.recoveryPreviewFooter) this.dom.recoveryPreviewFooter.classList.add('hidden');
  }

  async fetchRecoverySnapshotDetail(monthId, backupId) {
    if (!this._recoveryDetailCache) this._recoveryDetailCache = new Map();
    const cacheKey = `${monthId}::${backupId}`;
    if (this._recoveryDetailCache.has(cacheKey)) {
      return { success: true, backup: this._recoveryDetailCache.get(cacheKey) };
    }
    const res = await this.atlasService.getRosterBackupDetail(monthId, backupId);
    if (res.success && res.backup) {
      this._recoveryDetailCache.set(cacheKey, res.backup);
    }
    return res;
  }

  normalizeSnapshotRoster(fullBackup, totalDays) {
    const rosterObj = (fullBackup && fullBackup.roster && typeof fullBackup.roster === 'object') ? fullBackup.roster : {};
    const rawRows = Array.isArray(rosterObj.engineers)
      ? rosterObj.engineers
      : (Array.isArray(rosterObj.roster) ? rosterObj.roster : []);

    return rawRows.map((row) => {
      let shifts = row && row.shifts;
      if (shifts && !Array.isArray(shifts) && typeof shifts === 'object') {
        shifts = shiftsMapToArray(shifts, totalDays);
      }
      const normShifts = new Array(totalDays).fill('');
      if (Array.isArray(shifts)) {
        for (let i = 0; i < totalDays; i++) {
          normShifts[i] = String(shifts[i] ?? '').trim().toUpperCase();
        }
      }
      const uname = String((row && row.username) || '').trim().toLowerCase();
      const name = String((row && (row.name || row.full_name)) || uname || 'Unknown').trim();
      return {
        username: uname,
        name: toProperCase(name),
        shifts: normShifts,
        role: (row && row.role) || 'engineer',
        status: (row && row.status) || 'Active',
        default_weekly_offs: (row && Array.isArray(row.default_weekly_offs)) ? row.default_weekly_offs : ['Saturday', 'Sunday']
      };
    });
  }

  getRecoveryShiftBadgeStyle(shiftCode) {
    const code = String(shiftCode || '').trim().toUpperCase();
    if (!code) return 'background:#f8fafc;color:#94a3b8;';
    if (SHIFTS[code]) {
      return `background:${SHIFTS[code].bg};color:${SHIFTS[code].text};`;
    }
    if (isSwapShift(code)) {
      return `background:${SHIFTS.SW.bg};color:${SHIFTS.SW.text};`;
    }
    return 'background:#e2e8f0;color:#1e293b;';
  }

  renderRecoveryPreviewDiff(monthId, backupMeta, fullBackup) {
    const parsed = parsePeriodKey(monthId);
    const year = parsed ? parsed.year : this.state.currentYear;
    const month = parsed ? parsed.month : this.state.currentMonth;
    const totalDays = daysInMonth(year, month);
    const snapRows = this.normalizeSnapshotRoster(fullBackup, totalDays);
    const liveRows = (Array.isArray(this.state.gridRoster) && this.state.currentYear === year && this.state.currentMonth === month)
      ? this.state.gridRoster
      : [];

    const normText = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const liveByUsername = new Map();
    const liveByName = new Map();
    const liveOrderIndex = new Map();

    liveRows.forEach((lr, idx) => {
      liveOrderIndex.set(lr, idx);
      const u = normText(lr?.username);
      if (u && !liveByUsername.has(u)) liveByUsername.set(u, lr);
      const n = normText(lr?.name || lr?.full_name);
      if (n && !liveByName.has(n)) liveByName.set(n, lr);
      const fn = normText(lr?.full_name);
      if (fn && !liveByName.has(fn)) liveByName.set(fn, lr);
      if (Array.isArray(lr?.previous_names)) {
        lr.previous_names.forEach((alias) => {
          const a = normText(alias);
          if (a && !liveByName.has(a)) liveByName.set(a, lr);
        });
      }
      // Also index any directory aliases for this live row
      if (typeof this.findLiveEngineerMatch === 'function') {
        const dirDef = this.findLiveEngineerMatch(lr);
        if (dirDef) {
          const du = normText(dirDef.username);
          if (du && !liveByUsername.has(du)) liveByUsername.set(du, lr);
          const dn = normText(dirDef.name);
          if (dn && !liveByName.has(dn)) liveByName.set(dn, lr);
          const dfn = normText(dirDef.full_name);
          if (dfn && !liveByName.has(dfn)) liveByName.set(dfn, lr);
          if (Array.isArray(dirDef.previous_names)) {
            dirDef.previous_names.forEach((alias) => {
              const a = normText(alias);
              if (a && !liveByName.has(a)) liveByName.set(a, lr);
            });
          }
        }
      }
    });

    const matchedLiveRows = new Set();
    const pairedSnapEntries = snapRows.map((row) => {
      let liveRow = null;
      const snapUname = normText(row.username);
      const snapName = normText(row.name);

      // 1. Exact username match
      if (snapUname && liveByUsername.has(snapUname)) {
        const candidate = liveByUsername.get(snapUname);
        if (!matchedLiveRows.has(candidate)) liveRow = candidate;
      }

      // 2. Canonical directory match (resolves name, full_name & previous_names aliases)
      if (!liveRow && typeof this.findLiveEngineerMatch === 'function') {
        const dirMatch = this.findLiveEngineerMatch(row);
        if (dirMatch) {
          const canonU = normText(dirMatch.username);
          const canonN = normText(dirMatch.name || dirMatch.full_name);
          const candidate = (canonU && liveByUsername.get(canonU)) || (canonN && liveByName.get(canonN)) || null;
          if (candidate && !matchedLiveRows.has(candidate)) liveRow = candidate;
        }
      }

      // 3. Normalized display name fallback
      if (!liveRow && snapName && liveByName.has(snapName)) {
        const candidate = liveByName.get(snapName);
        if (!matchedLiveRows.has(candidate)) liveRow = candidate;
      }

      if (liveRow) matchedLiveRows.add(liveRow);

      let rowChangedCount = 0;
      for (let i = 0; i < totalDays; i++) {
        const snapVal = row.shifts[i] || '';
        const liveVal = liveRow && Array.isArray(liveRow.shifts) ? String(liveRow.shifts[i] ?? '').trim().toUpperCase() : '';
        if (liveRow && snapVal !== liveVal) rowChangedCount++;
      }

      const displayName = liveRow ? toProperCase(liveRow.name || row.name) : row.name;
      const renamedFrom = (liveRow && normText(liveRow.name) !== snapName) ? row.name : '';

      return {
        row,
        liveRow,
        isSnapOnly: liveRows.length > 0 && !liveRow,
        rowChangedCount,
        displayName,
        renamedFrom,
        sortGroup: liveRow ? 0 : 1,
        sortOrder: liveRow ? liveOrderIndex.get(liveRow) : 999999
      };
    });

    // Sort: matched rows in live grid order, then snapshot-only rows alphabetically
    pairedSnapEntries.sort((a, b) => {
      if (a.sortGroup !== b.sortGroup) return a.sortGroup - b.sortGroup;
      if (a.sortGroup === 0) return a.sortOrder - b.sortOrder;
      return a.displayName.localeCompare(b.displayName);
    });

    const liveOnlyRows = liveRows
      .filter((r) => !matchedLiveRows.has(r))
      .sort((a, b) => String(a?.name || a?.username || '').localeCompare(String(b?.name || b?.username || '')));

    const dayShortNames = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    let changedCells = 0;
    let snapshotOnlyCount = 0;
    pairedSnapEntries.forEach((e) => {
      changedCells += e.rowChangedCount;
      if (e.isSnapOnly) snapshotOnlyCount++;
    });

    const changedOnly = Boolean(this.dom.recoveryPreviewChangedOnlyToggle && this.dom.recoveryPreviewChangedOnlyToggle.checked);
    const visibleSnapEntries = changedOnly
      ? pairedSnapEntries.filter((e) => e.isSnapOnly || e.rowChangedCount > 0)
      : pairedSnapEntries;

    const headDays = [];
    for (let d = 1; d <= totalDays; d++) {
      const dow = new Date(year, month - 1, d).getDay();
      const isWknd = dow === 0 || dow === 6;
      headDays.push(`<th class="px-1 py-1.5 text-[10px] font-bold border-b border-r border-slate-200 dark:border-slate-700 min-w-[34px] text-center ${isWknd ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300' : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">${d}<div class="text-[9px] font-semibold opacity-75">${dayShortNames[dow]}</div></th>`);
    }

    const bodyRowsHtml = visibleSnapEntries.map(({ row, liveRow, isSnapOnly, displayName, renamedFrom, rowChangedCount }) => {
      const cells = [];
      for (let i = 0; i < totalDays; i++) {
        const snapVal = row.shifts[i] || '';
        const liveVal = liveRow && Array.isArray(liveRow.shifts) ? String(liveRow.shifts[i] ?? '').trim().toUpperCase() : '';
        const isChanged = Boolean(liveRow) && snapVal !== liveVal;

        const title = isChanged
          ? `Day ${i + 1}: Live "${liveVal || '—'}" → Snapshot "${snapVal || '—'}"`
          : `Day ${i + 1}: ${snapVal || 'Blank'}`;
        const ringClass = isChanged ? 'ring-2 ring-inset ring-amber-500 font-black' : 'font-semibold';
        cells.push(
          `<td class="px-0.5 py-1 text-[10px] text-center border-b border-r border-slate-200 dark:border-slate-700 whitespace-nowrap ${ringClass}" style="${this.getRecoveryShiftBadgeStyle(snapVal)}" title="${escapeHtml(title)}">${escapeHtml(snapVal || '·')}</td>`
        );
      }

      const nameBg = isSnapOnly
        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
        : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100';
      const nameTooltip = renamedFrom ? ` title="Snapshot name: ${escapeHtml(renamedFrom)}"` : '';
      return `
        <tr>
          <td class="sticky left-0 z-10 px-2.5 py-1.5 text-xs font-bold border-b border-r border-slate-300 dark:border-slate-700 whitespace-nowrap ${nameBg}"${nameTooltip}>
            <div class="flex items-center justify-between gap-1.5">
              <span>${escapeHtml(displayName)}${renamedFrom ? ' <span class="text-[9px] text-slate-400 font-normal">(' + escapeHtml(renamedFrom) + ')</span>' : ''}</span>
              ${isSnapOnly
                ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-emerald-200/80 text-emerald-900 font-extrabold uppercase">Only in snapshot</span>'
                : (rowChangedCount > 0 ? `<span class="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-extrabold">${rowChangedCount}</span>` : '')}
            </div>
          </td>
          ${cells.join('')}
        </tr>
      `;
    }).join('');

    const liveOnlyHtml = liveOnlyRows.map((row) => {
      const cells = [];
      for (let i = 0; i < totalDays; i++) {
        const liveVal = Array.isArray(row.shifts) ? String(row.shifts[i] ?? '').trim().toUpperCase() : '';
        cells.push(`<td class="px-0.5 py-1 text-[10px] text-center border-b border-r border-slate-200 dark:border-slate-700 opacity-50 line-through text-rose-700 dark:text-rose-300">${escapeHtml(liveVal || '·')}</td>`);
      }
      return `
        <tr class="bg-rose-50/40 dark:bg-rose-950/20">
          <td class="sticky left-0 z-10 px-2.5 py-1.5 text-xs font-bold border-b border-r border-slate-300 dark:border-slate-700 whitespace-nowrap bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200">
            <div class="flex items-center justify-between gap-1.5">
              <span>${escapeHtml(toProperCase(row.name || row.username || 'Unknown'))}</span>
              <span class="text-[9px] px-1.5 py-0.5 rounded bg-rose-200/80 text-rose-900 font-extrabold uppercase">Only in live</span>
            </div>
          </td>
          ${cells.join('')}
        </tr>
      `;
    }).join('');

    const ts = this.formatBackupTimestamp(fullBackup || backupMeta);
    const publisher = (fullBackup && fullBackup.published_by) || (backupMeta && backupMeta.published_by) || 'Admin';
    const hasDiff = changedCells > 0 || snapshotOnlyCount > 0 || liveOnlyRows.length > 0;
    const diffBadge = liveRows.length > 0
      ? `<span class="px-2 py-0.5 rounded-full font-bold ${hasDiff ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-emerald-100 text-emerald-900 border border-emerald-300'}">${changedCells} cell${changedCells === 1 ? '' : 's'} changed${snapshotOnlyCount ? ` • +${snapshotOnlyCount} row` : ''}${liveOnlyRows.length ? ` • -${liveOnlyRows.length} row` : ''}</span>`
      : '';

    if (this.dom.recoveryPreviewMeta) {
      this.dom.recoveryPreviewMeta.innerHTML = `
        <span class="font-bold text-slate-800 dark:text-slate-100">${escapeHtml(ts.formatted)}</span>
        ${ts.relative ? `<span class="text-slate-400">(${escapeHtml(ts.relative)})</span>` : ''}
        <span>• By <span class="font-semibold">${escapeHtml(publisher)}</span></span>
        <span>• <span class="font-semibold">${snapRows.length} Engineers</span></span>
        ${diffBadge}
      `;
    }

    if (this.dom.recoveryPreviewTableContainer) {
      if (snapRows.length === 0) {
        this.dom.recoveryPreviewTableContainer.innerHTML = `<div class="p-8 text-center text-xs text-slate-500">This snapshot contains no engineer rows.</div>`;
      } else if (changedOnly && visibleSnapEntries.length === 0 && liveOnlyRows.length === 0) {
        this.dom.recoveryPreviewTableContainer.innerHTML = `<div class="p-8 text-center text-xs text-emerald-700 dark:text-emerald-300 font-semibold">All shifts match the current live grid — 0 differences found.</div>`;
      } else {
        this.dom.recoveryPreviewTableContainer.innerHTML = `
          <table class="border-collapse w-full text-left">
            <thead class="sticky top-0 z-20">
              <tr>
                <th class="sticky left-0 z-30 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-r border-slate-300 dark:border-slate-700 min-w-[160px]">Engineer</th>
                ${headDays.join('')}
              </tr>
            </thead>
            <tbody>
              ${bodyRowsHtml}
              ${liveOnlyHtml}
            </tbody>
          </table>
        `;
      }
    }

    this._activeRecoveryPreview = {
      monthId,
      backupMeta,
      fullBackup,
      formattedDate: ts.formatted
    };
  }

  async openRecoveryPreview(monthId, backupMeta) {
    if (this.dom.recoveryModalDialog) {
      this.dom.recoveryModalDialog.classList.remove('max-w-2xl');
      this.dom.recoveryModalDialog.classList.add('max-w-5xl');
    }
    if (this.dom.recoveryModalTitle) {
      this.dom.recoveryModalTitle.textContent = 'Snapshot Preview (Read-Only)';
    }
    if (this.dom.recoveryPreviewChangedOnlyToggle) {
      this.dom.recoveryPreviewChangedOnlyToggle.checked = false;
    }
    if (this.dom.recoveryListView) this.dom.recoveryListView.classList.add('hidden');
    if (this.dom.recoveryListFooter) this.dom.recoveryListFooter.classList.add('hidden');
    if (this.dom.recoveryPreviewPanel) this.dom.recoveryPreviewPanel.classList.remove('hidden');
    if (this.dom.recoveryPreviewFooter) this.dom.recoveryPreviewFooter.classList.remove('hidden');
    if (this.dom.recoveryPreviewLoading) this.dom.recoveryPreviewLoading.classList.remove('hidden');
    if (this.dom.recoveryPreviewTableContainer) this.dom.recoveryPreviewTableContainer.innerHTML = '';
    if (this.dom.recoveryPreviewMeta) this.dom.recoveryPreviewMeta.innerHTML = '';

    const detailRes = await this.fetchRecoverySnapshotDetail(monthId, backupMeta.backup_id);
    if (this.dom.recoveryPreviewLoading) this.dom.recoveryPreviewLoading.classList.add('hidden');

    if (!detailRes.success || !detailRes.backup) {
      if (this.dom.recoveryPreviewTableContainer) {
        this.dom.recoveryPreviewTableContainer.innerHTML = `<div class="p-8 text-center text-xs text-rose-600 font-semibold">${escapeHtml(detailRes.message || 'Could not load snapshot preview.')}</div>`;
      }
      return;
    }

    this.renderRecoveryPreviewDiff(monthId, backupMeta, detailRes.backup);
    if (this.dom.recoveryPreviewTableContainer) {
      triggerReveal(this.dom.recoveryPreviewTableContainer);
    }
  }

  async exportRecoverySnapshotToExcel(monthId, backupMeta, fullBackup = null, triggerBtn = null) {
    const origHtml = triggerBtn ? triggerBtn.innerHTML : null;
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.innerHTML = `<i class="ph ph-spinner animate-spin"></i> Exporting...`;
    }
    try {
      let resolved = fullBackup;
      if (!resolved) {
        const detailRes = await this.fetchRecoverySnapshotDetail(monthId, backupMeta.backup_id);
        if (!detailRes.success || !detailRes.backup) {
          this.showToast(detailRes.message || 'Failed to load snapshot for Excel export.', 'error');
          return;
        }
        resolved = detailRes.backup;
      }

      const parsed = parsePeriodKey(monthId);
      const year = parsed ? parsed.year : this.state.currentYear;
      const month = parsed ? parsed.month : this.state.currentMonth;
      const totalDays = daysInMonth(year, month);
      const snapRows = this.normalizeSnapshotRoster(resolved, totalDays);
      if (snapRows.length === 0) {
        this.showToast('Snapshot has no engineer rows to export.', 'error');
        return;
      }

      const ts = this.formatBackupTimestamp(resolved || backupMeta);
      const code = monthLabel(`${year}-${String(month).padStart(2, '0')}`, 'code');
      const customFileName = `NOC_Shift_Roster_${code}_Recovery_${ts.fileStamp}.xlsx`;
      await ExcelService.exportRosterToExcel(
        snapRows,
        year,
        month,
        totalDays,
        this.state.constraints || {},
        customFileName
      );
      this.showToast(`Exported ${customFileName}`);
    } catch (err) {
      console.error('Recovery Excel export error:', err);
      this.showToast(`Excel export failed: ${err.message || err}`, 'error');
    } finally {
      if (triggerBtn && origHtml !== null) {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = origHtml;
      }
    }
  }

  async executeRestoreRecoverySnapshot(monthId, backupId, formattedDate) {
    if (!confirm(`Restore snapshot from ${formattedDate}?\n\nYour current live grid will be auto-saved as a backup before restoring.`)) {
      return;
    }
    const res = await this.atlasService.restoreRosterBackup(backupId, monthId);
    if (res.success) {
      await this.loadGridRosterForPeriod(this.state.currentYear, this.state.currentMonth);
      this.renderHeaders();
      this.renderRoster();
      this.renderDailyCoverage();
      this.runRuleAudit();
      if (this.dom.recoveryModal) this.dom.recoveryModal.classList.add('hidden');
      this.showToast(`Restored snapshot from ${formattedDate}`);
    } else {
      alert(res.message || 'Failed to restore snapshot.');
    }
  }

  // --- Monthly Swap Data Ledger & Carry-Forward Modal ---

  _getCurrentPeriodKey() {
    return `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
  }

  _getCachedSwapCarry(periodKey) {
    if (!this._swapCarryCache) this._swapCarryCache = new Map();
    return this._swapCarryCache.get(periodKey) || { carried_in: [], carried_out: [] };
  }

  updateSwapDataBadge() {
    const badge = this.dom.swapDataPendingBadge;
    if (!badge) return;
    const periodKey = this._getCurrentPeriodKey();
    const cached = this._getCachedSwapCarry(periodKey);
    const ledger = computeMonthSwapLedger({
      year: this.state.currentYear,
      month: this.state.currentMonth,
      totalDays: this.state.totalDays,
      gridRoster: this.state.gridRoster || [],
      engineersList: this.state.engineersList || [],
      lockedCells: this.state.lockedCells || {},
      carriedIn: cached.carried_in || [],
      carriedOut: cached.carried_out || []
    });
    const pending = ledger.pendingCount || 0;
    if (pending > 0) {
      badge.textContent = String(pending);
      badge.classList.remove('hidden');
    } else {
      badge.textContent = '0';
      badge.classList.add('hidden');
    }
    this._lastSwapLedger = ledger;
  }

  async refreshSwapCarryCache(periodKey = this._getCurrentPeriodKey()) {
    if (!this._swapCarryCache) this._swapCarryCache = new Map();
    const prev = this._swapCarryCache.get(periodKey);
    const prevSig = prev ? JSON.stringify(prev.carried_in || []) : '';
    const res = await this.atlasService.getSwapCarryForwards(periodKey);
    let nextSig = prevSig;
    if (res && res.success) {
      const nextCarriedIn = Array.isArray(res.carried_in) ? res.carried_in : [];
      const nextCarriedOut = Array.isArray(res.carried_out) ? res.carried_out : [];
      nextSig = JSON.stringify(nextCarriedIn);
      this._swapCarryCache.set(periodKey, {
        carried_in: nextCarriedIn,
        carried_out: nextCarriedOut
      });
    } else if (!this._swapCarryCache.has(periodKey)) {
      this._swapCarryCache.set(periodKey, { carried_in: [], carried_out: [] });
    }
    if (periodKey === this._getCurrentPeriodKey()) {
      this.updateSwapDataBadge();
      if (nextSig !== prevSig && this.dom.rosterTableBody && Array.isArray(this.state.gridRoster) && this.state.gridRoster.length > 0) {
        this.renderRoster({ preserveScroll: true });
      }
    }
    return this._swapCarryCache.get(periodKey);
  }

  closeSwapDataModal() {
    if (this.dom.swapDataModal) this.dom.swapDataModal.classList.add('hidden');
  }

  _populateSwapModalMonthSelect(selectedKey) {
    const sel = this.dom.swapModalMonthSelect;
    if (!sel) return;
    const keys = new Set();
    if (this.dom.monthSelect && this.dom.monthSelect.options) {
      Array.from(this.dom.monthSelect.options).forEach(opt => {
        if (opt && /^\d{4}-(0[1-9]|1[0-2])$/.test(opt.value)) keys.add(opt.value);
      });
    }
    const curKey = this._getCurrentPeriodKey();
    keys.add(curKey);
    keys.add(getPrevPeriodKey(curKey));
    keys.add(getNextPeriodKey(curKey));
    if (selectedKey) {
      keys.add(selectedKey);
      const p = getPrevPeriodKey(selectedKey);
      const n = getNextPeriodKey(selectedKey);
      if (p) keys.add(p);
      if (n) keys.add(n);
    }
    const sorted = Array.from(keys).filter(Boolean).sort();
    sel.innerHTML = sorted
      .map(k => `<option value="${escapeHtml(k)}"${k === selectedKey ? ' selected' : ''}>${escapeHtml(formatPeriodShort(k))}</option>`)
      .join('');
    sel.value = selectedKey;
  }

  async _getSwapModalRosterData(periodKey) {
    const liveKey = this._getCurrentPeriodKey();
    if (periodKey === liveKey) {
      return {
        isLiveGrid: true,
        rosterStatus: String(this.state.currentRosterStatus || 'published').trim().toLowerCase(),
        year: this.state.currentYear,
        month: this.state.currentMonth,
        totalDays: this.state.totalDays,
        gridRoster: this.state.gridRoster || [],
        lockedCells: this.state.lockedCells || {}
      };
    }

    if (!this._swapModalRosterCache) this._swapModalRosterCache = new Map();
    if (this._swapModalRosterCache.has(periodKey)) {
      return this._swapModalRosterCache.get(periodKey);
    }

    const parsed = parsePeriodKey(periodKey);
    const year = parsed.year;
    const month = parsed.month;
    const totalDays = daysInMonth(year, month);
    let gridRoster = [];
    let rosterStatus = 'empty';

    try {
      const remoteDoc = await this.atlasService.getRoster(periodKey);
      const rawRows = remoteDoc && Array.isArray(remoteDoc.engineers) && remoteDoc.engineers.length > 0
        ? remoteDoc.engineers
        : (remoteDoc && Array.isArray(remoteDoc.roster) && remoteDoc.roster.length > 0 ? remoteDoc.roster : []);
      if (rawRows.length > 0) {
        const remoteEngineers = this._dedupeRosterRowsByUsername(
          rawRows.map(e => this._normalizeRosterRow(e, totalDays, false))
        );
        gridRoster = this.sortGridRosterByWeekOffs(
          this.filterGridEngineersForPeriod(remoteEngineers, year, month)
        );
        rosterStatus = String(remoteDoc.status || 'published').trim().toLowerCase();
      }
    } catch (err) {
      console.warn(`[SwapData] Remote fetch failed for ${periodKey}:`, err);
    }

    if (gridRoster.length === 0 && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`rosterx_grid_${periodKey}`);
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr) && arr.length > 0) {
            const norm = this._dedupeRosterRowsByUsername(
              arr.map(e => this._normalizeRosterRow(e, totalDays, false))
            );
            gridRoster = this.sortGridRosterByWeekOffs(
              this.filterGridEngineersForPeriod(norm, year, month)
            );
            rosterStatus = 'draft';
          }
        }
      } catch (e) {
        console.warn('[SwapData] Local fallback parse failed:', e);
      }
    }

    let lockedCells = {};
    if (typeof localStorage !== 'undefined') {
      try {
        const rawLocks = localStorage.getItem(`rosterx_locks_${periodKey}`);
        if (rawLocks) lockedCells = JSON.parse(rawLocks) || {};
      } catch (e) {
        lockedCells = {};
      }
    }

    const data = { isLiveGrid: false, rosterStatus, year, month, totalDays, gridRoster, lockedCells };
    if (gridRoster.length > 0) {
      this._swapModalRosterCache.set(periodKey, data);
    }
    return data;
  }

  _updateSwapModalStatusBadge(isLive, rosterStatus) {
    const badge = this.dom.swapModalSourceBadge;
    if (!badge) return;
    badge.classList.remove('hidden');
    const st = String(rosterStatus || '').trim().toLowerCase();
    if (isLive) {
      badge.textContent = st === 'draft' ? 'Live · Draft' : 'Live · Published';
      badge.className = st === 'draft'
        ? 'px-1.5 py-px rounded-full text-[9px] font-bold uppercase tracking-wide shrink-0 bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700'
        : 'px-1.5 py-px rounded-full text-[9px] font-bold uppercase tracking-wide shrink-0 bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800';
      return;
    }
    if (st === 'draft') {
      badge.textContent = 'Saved Draft';
      badge.className = 'px-1.5 py-px rounded-full text-[9px] font-bold uppercase tracking-wide shrink-0 bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700';
    } else if (st === 'published') {
      badge.textContent = 'Published';
      badge.className = 'px-1.5 py-px rounded-full text-[9px] font-bold uppercase tracking-wide shrink-0 bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700';
    } else {
      badge.textContent = 'No Roster';
      badge.className = 'px-1.5 py-px rounded-full text-[9px] font-bold uppercase tracking-wide shrink-0 bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700';
    }
  }

  async switchSwapDataModalMonth(periodKey) {
    if (!periodKey || !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) return;
    const body = this.dom.swapDataModalBody;
    if (!body) return;

    this._swapModalPeriodKey = periodKey;
    this._activeCrossSwapPreviewKey = null;
    this._crossSwapPreviewSelectedDays = new Set();
    this._crossSwapPreviewFilter = 'all';
    this._populateSwapModalMonthSelect(periodKey);

    const nextKey = getNextPeriodKey(periodKey);
    const periodLabel = formatPeriodShort(periodKey);
    const nextLabel = formatPeriodShort(nextKey);
    if (this.dom.swapDataModalTitle) {
      this.dom.swapDataModalTitle.textContent = `Swap Data — ${periodLabel}`;
    }
    if (this.dom.swapDataModalSubtitle) {
      this.dom.swapDataModalSubtitle.textContent = `Direct & cross-swap ledger · ${nextLabel}`;
    }
    if (this.dom.btnSwapCarryAllPending) {
      this.dom.btnSwapCarryAllPending.classList.add('hidden');
      this.dom.btnSwapCarryAllPending.classList.remove('inline-flex');
    }

    const isLive = periodKey === this._getCurrentPeriodKey();
    if (this.dom.swapModalSourceBadge) {
      this.dom.swapModalSourceBadge.classList.remove('hidden');
      this.dom.swapModalSourceBadge.textContent = isLive ? 'Live Grid' : 'Loading…';
      this.dom.swapModalSourceBadge.className = 'px-1.5 py-px rounded-full text-[9px] font-bold uppercase tracking-wide shrink-0 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700';
    }

    setBusy(body, true);
    body.innerHTML = renderAuditStreamSkeleton(4);

    let rosterData;
    try {
      const [_, loadedRoster] = await Promise.all([
        this.refreshSwapCarryCache(periodKey),
        this._getSwapModalRosterData(periodKey)
      ]);
      rosterData = loadedRoster;
    } finally {
      setBusy(body, false);
    }

    // Ignore stale async response if user switched again while loading
    if (this._swapModalPeriodKey !== periodKey) return;
    this._swapModalRosterData = rosterData;
    this._updateSwapModalStatusBadge(isLive, rosterData?.rosterStatus);
    this.renderSwapDataModal(periodKey, rosterData);
  }

  async openSwapDataModal() {
    const modal = this.dom.swapDataModal;
    const body = this.dom.swapDataModalBody;
    if (!modal || !body) return;

    // Clear remote preview cache on fresh open so DB changes always reflect
    if (this._swapModalRosterCache) this._swapModalRosterCache.clear();
    modal.classList.remove('hidden');
    await this.switchSwapDataModalMonth(this._getCurrentPeriodKey());
  }

  _buildCarryPayloadFromPair(pair, fromMonth, toMonth, note = '') {
    return {
      from_month: fromMonth,
      to_month: toMonth,
      owed_by: pair.owedBy.key,
      owed_by_name: pair.owedBy.name,
      owed_to: pair.owedTo.key,
      owed_to_name: pair.owedTo.name,
      swap_code: pair.swapCode || '',
      days_count: pair.pendingDays || pair.transferDays || 1,
      source_dates: pair.sourceDates || [],
      note: note || ''
    };
  }

  async carryForwardPendingPair(pair, customNote = '') {
    if (!pair) return;
    const periodKey = this._swapModalPeriodKey || this._getCurrentPeriodKey();
    const nextKey = getNextPeriodKey(periodKey);
    const nextLabel = formatPeriodShort(nextKey);
    const days = pair.pendingDays || pair.transferDays || 1;
    const res = await this.atlasService.saveSwapCarryForwards([
      this._buildCarryPayloadFromPair(pair, periodKey, nextKey, customNote)
    ]);
    if (res && res.success) {
      await this.refreshSwapCarryCache(periodKey);
      if (this._swapCarryCache) this._swapCarryCache.delete(nextKey);
      this.renderSwapDataModal(periodKey);
      this.showToast(`Carried ${pair.owedBy.name} → ${pair.owedTo.name} (${days}d) to ${nextLabel}`);
    } else {
      this.showToast((res && res.message) || 'Failed to carry forward swap', 'error');
    }
  }

  async carryForwardAllPendingSwaps() {
    const ledger = this._lastSwapLedger;
    if (!ledger || !Array.isArray(ledger.pendingPairs) || ledger.pendingPairs.length === 0) return;
    const periodKey = ledger.periodKey;
    const nextKey = ledger.nextPeriodKey;
    const nextLabel = formatPeriodShort(nextKey);
    const btn = this.dom.btnSwapCarryAllPending;
    if (btn) btn.disabled = true;
    try {
      const items = ledger.pendingPairs.map(p => this._buildCarryPayloadFromPair(p, periodKey, nextKey));
      const res = await this.atlasService.saveSwapCarryForwards(items);
      if (res && res.success) {
        await this.refreshSwapCarryCache(periodKey);
        if (this._swapCarryCache) this._swapCarryCache.delete(nextKey);
        this.renderSwapDataModal(periodKey);
        this.showToast(`Carried ${res.count || items.length} pending swap(s) to ${nextLabel}`);
      } else {
        this.showToast((res && res.message) || 'Failed to carry forward pending swaps', 'error');
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async updateSwapCarryStatus(carryId, status) {
    if (!carryId) return;
    const periodKey = this._swapModalPeriodKey || this._getCurrentPeriodKey();
    const res = await this.atlasService.updateSwapCarryForwardStatus(carryId, status);
    if (res && res.success) {
      await this.refreshSwapCarryCache(periodKey);
      if (this._swapCarryCache) {
        this._swapCarryCache.delete(getNextPeriodKey(periodKey));
        this._swapCarryCache.delete(getPrevPeriodKey(periodKey));
      }
      this.renderSwapDataModal(periodKey);
      const msg = status === 'delete'
        ? 'Removed carry-forward entry'
        : (status === 'settled' ? 'Marked carried-in swap as settled' : 'Re-opened swap as pending');
      this.showToast(msg);
    } else {
      this.showToast((res && res.message) || 'Failed to update swap status', 'error');
    }
  }

  resolveUnmappedSwapCell(engIndex, dayIndex, newCode) {
    const liveKey = this._getCurrentPeriodKey();
    if (this._swapModalPeriodKey && this._swapModalPeriodKey !== liveKey) {
      this.showToast('Switch the main grid to this month to edit cells directly.', 'error');
      return;
    }
    const row = Array.isArray(this.state.gridRoster) ? this.state.gridRoster[engIndex] : null;
    if (!row || !Array.isArray(row.shifts) || dayIndex < 0 || dayIndex >= this.state.totalDays) return;
    const targetCode = String(newCode || '').trim().toUpperCase();
    if (!targetCode) return;
    const engName = row.name;
    const dayNum = dayIndex + 1;
    this.recordHistorySnapshot(`Remap ${engName} Day ${dayNum} swap to [${targetCode}]`);
    row.shifts[dayIndex] = targetCode;
    if (targetCode.startsWith('SW')) {
      if (!this.state.lockedCells[engName]) this.state.lockedCells[engName] = {};
      this.state.lockedCells[engName][dayNum] = true;
    } else if (this.state.lockedCells[engName]) {
      delete this.state.lockedCells[engName][dayNum];
    }
    this.saveLockedCells();
    this.saveCurrentGridRoster();
    this.renderRoster();
    this.atlasService.notifyStatusChange('unsaved');
    this.renderSwapDataModal(liveKey);
    this.showToast(`Mapped ${engName} Day ${dayNum} to [${targetCode}] — click Save & Publish to sync.`);
  }

  assignCrossSwapInGrid(sug) {
    if (!sug) return;
    const liveKey = this._getCurrentPeriodKey();
    if (this._swapModalPeriodKey && this._swapModalPeriodKey !== liveKey) {
      this.showToast('Open this month on the main grid before assigning.', 'error');
      return;
    }
    const selectedDays = this._crossSwapPreviewSelectedDays instanceof Set ? this._crossSwapPreviewSelectedDays : new Set();
    if (selectedDays.size === 0) {
      this.showToast('Select at least one candidate date first.', 'error');
      return;
    }

    const previewInfo = findCrossSwapCandidateDates({
      owedBy: sug.owedBy,
      owedTo: sug.owedTo,
      gridRoster: this.state.gridRoster || [],
      engineersList: this.state.engineersList || [],
      year: this.state.currentYear,
      month: this.state.currentMonth,
      totalDays: this.state.totalDays,
      lockedCells: this.state.lockedCells || {},
      constraints: this.state.constraints || {}
    });

    const chosen = (previewInfo.candidates || []).filter(c => selectedDays.has(c.day));
    if (chosen.length === 0) {
      this.showToast('Selected dates are no longer available. Please refresh preview.', 'error');
      return;
    }

    const takerRow = this.state.gridRoster[previewInfo.takerRowIndex];
    const coverRow = this.state.gridRoster[previewInfo.coverRowIndex];
    if (!takerRow || !coverRow) return;

    const dayList = chosen.map(c => `Day ${c.day}`).join(', ');
    this.recordHistorySnapshot(`Cross-swap ${takerRow.name} (${previewInfo.takerSwapCode}) ↔ ${coverRow.name} on ${dayList}`);

    chosen.forEach(c => {
      // C (owedTo) takes SW<A> (locked); A (owedBy) covers C's original shift (locked)
      takerRow.shifts[c.dayIndex] = c.takerAfter;
      coverRow.shifts[c.dayIndex] = c.coverAfter;
      if (!this.state.lockedCells[takerRow.name]) this.state.lockedCells[takerRow.name] = {};
      if (!this.state.lockedCells[coverRow.name]) this.state.lockedCells[coverRow.name] = {};
      this.state.lockedCells[takerRow.name][c.day] = true;
      this.state.lockedCells[coverRow.name][c.day] = true;
    });

    this.saveLockedCells();
    this.saveCurrentGridRoster();
    this._activeCrossSwapPreviewKey = null;
    this._crossSwapPreviewSelectedDays = new Set();
    if (this._swapModalRosterCache) this._swapModalRosterCache.delete(liveKey);
    this.renderRoster();
    this.atlasService.notifyStatusChange('unsaved');
    this.renderSwapDataModal(liveKey);
    this.showToast(`Assigned cross-swap on ${dayList}: ${takerRow.name} → ${previewInfo.takerSwapCode}, ${coverRow.name} covers. Click Save Draft or Save & Publish to sync.`);
  }

  renderSwapDataModal(periodKey = this._swapModalPeriodKey || this._getCurrentPeriodKey(), rosterDataOverride = null) {
    const body = this.dom.swapDataModalBody;
    if (!body) return;

    const liveKey = this._getCurrentPeriodKey();
    const isViewingLive = periodKey === liveKey;
    const parsed = parsePeriodKey(periodKey);
    const activeData = rosterDataOverride || (isViewingLive
      ? {
          isLiveGrid: true,
          rosterStatus: String(this.state.currentRosterStatus || 'published').trim().toLowerCase(),
          year: this.state.currentYear,
          month: this.state.currentMonth,
          totalDays: this.state.totalDays,
          gridRoster: this.state.gridRoster || [],
          lockedCells: this.state.lockedCells || {}
        }
      : (this._swapModalRosterData && this._swapModalRosterData.year === parsed.year && this._swapModalRosterData.month === parsed.month
          ? this._swapModalRosterData
          : { isLiveGrid: false, rosterStatus: 'empty', year: parsed.year, month: parsed.month, totalDays: daysInMonth(parsed.year, parsed.month), gridRoster: [], lockedCells: {} }));
    this._updateSwapModalStatusBadge(isViewingLive, activeData.rosterStatus);

    const cached = this._getCachedSwapCarry(periodKey);
    const ledger = computeMonthSwapLedger({
      year: activeData.year,
      month: activeData.month,
      totalDays: activeData.totalDays,
      gridRoster: activeData.gridRoster || [],
      engineersList: this.state.engineersList || [],
      lockedCells: activeData.lockedCells || {},
      carriedIn: cached.carried_in || [],
      carriedOut: cached.carried_out || []
    });
    this._lastSwapLedger = ledger;
    if (isViewingLive) this.updateSwapDataBadge();

    const activeAuthUser = (window.authService && window.authService.getCurrentUser()) || null;
    const isAdmin = Boolean(activeAuthUser && (activeAuthUser.role === 'admin' || activeAuthUser.role === 'administrator' || activeAuthUser.username === 'admin'));
    const nextLabel = formatPeriodShort(ledger.nextPeriodKey);
    const prevLabel = formatPeriodShort(getPrevPeriodKey(periodKey));
    const fmtMonthTiny = (pk) => formatPeriodShort(pk).split(' ')[0] || pk;
    const nextTiny = fmtMonthTiny(ledger.nextPeriodKey);
    const prevTiny = fmtMonthTiny(getPrevPeriodKey(periodKey));

    if (this.dom.btnSwapCarryAllPending && this.dom.btnSwapCarryAllLabel) {
      if (isAdmin && ledger.pendingPairs.length > 0) {
        this.dom.btnSwapCarryAllLabel.textContent = `Carry All → ${nextTiny}`;
        this.dom.btnSwapCarryAllPending.title = `Carry all ${ledger.pendingPairs.length} pending swap(s) to ${nextLabel}`;
        this.dom.btnSwapCarryAllPending.classList.remove('hidden');
        this.dom.btnSwapCarryAllPending.classList.add('inline-flex');
      } else {
        this.dom.btnSwapCarryAllPending.classList.add('hidden');
        this.dom.btnSwapCarryAllPending.classList.remove('inline-flex');
      }
    }

    const fmtDateShort = (iso) => {
      const m = String(iso || '').match(/^\d{4}-(\d{2})-(\d{2})$/);
      if (!m) return String(iso || '—');
      const d = Number(m[2]);
      const mo = Number(m[1]);
      const shortNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return `${d} ${shortNames[mo - 1] || ''}`.trim();
    };

    const crossCount = (ledger.crossSwapCycles?.length || 0) + (ledger.crossSwapSuggestions?.length || 0);
    const directBalancedLegs = (ledger.pairedRows || []).filter(r => r.matchType === 'direct').length;
    const crossBalancedLegs = (ledger.pairedRows || []).filter(r => r.matchType === 'cross_swap').length;
    const balancedTotal = directBalancedLegs * 2 + crossBalancedLegs;
    const kpiHtml = `
      <div class="flex flex-wrap items-center gap-1.5 text-[11px] leading-none">
        <span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold">Total <strong class="font-mono font-black text-slate-900 dark:text-white">${ledger.totalSwaps}</strong></span>
        <span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200 font-semibold">Balanced <strong class="font-mono font-black">${balancedTotal}</strong></span>
        <span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg ${crossCount > 0 ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-300 dark:border-cyan-700 text-cyan-800 dark:text-cyan-200' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'} border font-semibold">Cross <strong class="font-mono font-black">${crossCount}</strong></span>
        <span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg ${ledger.pendingCount > 0 ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'} border font-semibold">Pending <strong class="font-mono font-black">${ledger.pendingCount}</strong></span>
        <span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 text-indigo-800 dark:text-indigo-200 font-semibold">In <strong class="font-mono font-black">${ledger.carriedInTotal}d</strong></span>
      </div>
    `;

    // Notice when viewing a saved month with no roster data yet
    const emptyMonthNotice = (!isViewingLive && (!activeData.gridRoster || activeData.gridRoster.length === 0)) ? `
      <div class="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
        <i class="ph ph-info text-sm shrink-0 text-slate-500"></i>
        <span>No saved roster for <strong>${escapeHtml(formatPeriodShort(periodKey))}</strong> — showing carry-forward records only.</span>
      </div>
    ` : '';

    // Highlighted Pending Section (compact 2-column grid on desktop)
    let pendingCardsHtml = '';
    if (ledger.pendingPairs.length === 0 && ledger.unmappedSwaps.length === 0) {
      pendingCardsHtml = `
        <div class="px-3 py-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200 text-[11px] flex items-center gap-2">
          <i class="ph-fill ph-check-circle text-emerald-600 dark:text-emerald-400 text-base shrink-0"></i>
          <span class="font-bold">All swaps balanced for ${escapeHtml(formatPeriodShort(periodKey))}.</span>
        </div>
      `;
    } else {
      const pairCards = ledger.pendingPairs.map((pair, idx) => {
        const carriedOut = pair.carriedOutDoc;
        const datesChips = (pair.sourceDates || []).slice(0, 6).map(dt =>
          `<span class="px-1 py-px rounded bg-white/90 dark:bg-slate-900/80 border border-amber-300/70 dark:border-amber-700/70 text-[9.5px] font-mono font-bold text-slate-700 dark:text-slate-200 leading-tight">${escapeHtml(fmtDateShort(dt))}</span>`
        ).join('');
        const carryInBadge = pair.carriedInDays > 0
          ? `<span class="px-1 py-px rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 text-[9.5px] font-bold" title="Carried from ${escapeHtml(prevLabel)}">+${pair.carriedInDays}d ${escapeHtml(prevTiny)}</span>`
          : '';
        const carriedOutBadge = carriedOut
          ? `<span class="px-1 py-px rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[9.5px] font-bold" title="Carried to ${escapeHtml(nextLabel)}">✓${escapeHtml(nextTiny)}</span>`
          : '';
        const actionBtns = isAdmin ? `
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" data-carry-pair-idx="${idx}" class="btn-carry-pair px-2 py-0.5 rounded-md ${carriedOut ? 'bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100' : 'bg-amber-500 hover:bg-amber-400 text-slate-950'} text-[10px] font-black whitespace-nowrap transition cursor-pointer" title="${carriedOut ? `Update carry-forward to ${escapeHtml(nextLabel)}` : `Carry forward to ${escapeHtml(nextLabel)}`}">
              ${carriedOut ? `↻ ${escapeHtml(nextTiny)}` : `→ ${escapeHtml(nextTiny)}`}
            </button>
            ${carriedOut ? `<button type="button" data-delete-carry-id="${escapeHtml(carriedOut.carry_id)}" class="btn-delete-carry px-1.5 py-0.5 rounded-md bg-white hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 text-[10px] font-bold transition cursor-pointer" title="Undo carry-forward to ${escapeHtml(nextLabel)}">Undo</button>` : ''}
            ${pair.carriedInEntries.map(ci => `<button type="button" data-settle-carry-id="${escapeHtml(ci.carry_id)}" class="btn-settle-carry px-1.5 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold transition cursor-pointer" title="Mark carried-in swap from ${escapeHtml(prevLabel)} as settled">Settle</button>`).join('')}
          </div>
        ` : '';

        return `
          <div class="px-2.5 py-1.5 rounded-lg bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/80 flex items-center justify-between gap-2">
            <div class="min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
              <span class="font-extrabold text-slate-900 dark:text-white truncate">${escapeHtml(pair.owedBy.name)}</span>
              <span class="text-[10px] font-bold text-amber-800 dark:text-amber-300">→</span>
              <span class="font-extrabold text-slate-900 dark:text-white truncate">${escapeHtml(pair.owedTo.name)}</span>
              <span class="px-1.5 py-px rounded-full bg-amber-500 text-slate-950 text-[9.5px] font-black font-mono leading-tight">${pair.pendingDays}d</span>
              ${pair.swapCode ? `<span class="px-1 py-px rounded bg-slate-900 text-yellow-300 text-[9.5px] font-black font-mono leading-tight">${escapeHtml(pair.swapCode)}</span>` : ''}
              <span class="text-[9.5px] text-slate-500 dark:text-slate-400 font-mono">T:${pair.firstTookCount} R:${pair.counterTookCount}</span>
              ${datesChips}
              ${carryInBadge}
              ${carriedOutBadge}
            </div>
            ${actionBtns}
          </div>
        `;
      }).join('');

      const activePeerOptions = (this.state.engineersList || []).filter(e => e && String(e.status || '').toLowerCase() !== 'resigned');
      const unmappedCards = ledger.unmappedSwaps.map((ev, uIdx) => {
        const peerOptsHtml = activePeerOptions
          .filter(e => String(e.username || e.name || '').trim().toLowerCase() !== ev.takerKey && String(e.name || '').trim().toLowerCase() !== String(ev.takerRawName || '').trim().toLowerCase())
          .map(e => {
            const pCode = getEngineerSwapCode(e, this.state.engineersList);
            const pName = toProperCase(e.name || e.full_name || e.username || 'Team Member');
            return `<option value="${escapeHtml(pCode)}">${escapeHtml(pName)} (${escapeHtml(pCode)})</option>`;
          }).join('');
        const fixControlsHtml = (isAdmin && isViewingLive && Number.isInteger(ev.engIndex) && Number.isInteger(ev.dayIndex)) ? `
          <div class="flex items-center gap-1 shrink-0">
            <select data-unmapped-idx="${uIdx}" class="sel-map-orphan rounded-md border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-1.5 py-0.5 text-[10px] font-semibold focus:outline-none">
              <option value="">Map…</option>
              ${peerOptsHtml}
              <option value="OFF">OFF</option>
            </select>
            <button type="button" data-unmapped-idx="${uIdx}" class="btn-apply-orphan-map px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold transition cursor-pointer">Fix</button>
          </div>
        ` : (isAdmin && !isViewingLive ? `<span class="text-[9.5px] text-rose-700/80 dark:text-rose-300/80 italic shrink-0">Open on grid to fix</span>` : '');
        return `
        <div class="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-300 dark:border-rose-800/80 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
          <div class="flex flex-wrap items-center gap-1">
            <span class="px-1 py-px rounded bg-rose-600 text-white text-[9px] font-black uppercase">Unmapped</span>
            <strong class="text-slate-900 dark:text-white">${escapeHtml(ev.takerName)}</strong>
            <span class="px-1 py-px rounded bg-slate-900 text-yellow-300 font-mono text-[9.5px] font-black">${escapeHtml(ev.code)}</span>
            <span class="text-slate-600 dark:text-slate-300 font-mono text-[10px]">${escapeHtml(fmtDateShort(ev.dateIso))}</span>
            ${ev.isSelf ? '<span class="text-[10px] text-rose-700 dark:text-rose-300">(Self)</span>' : ''}
          </div>
          ${fixControlsHtml}
        </div>
      `;
      }).join('');

      pendingCardsHtml = `<div class="grid grid-cols-1 lg:grid-cols-2 gap-1.5">${pairCards}${unmappedCards}</div>`;
    }

    // Cross-Swap Section: Compact 2-column grid of cycles + open chain suggestions with Preview & Assign
    const cycles = ledger.crossSwapCycles || [];
    const suggestions = ledger.crossSwapSuggestions || [];
    const activePreviewSug = this._activeCrossSwapPreviewKey
      ? suggestions.find(s => s.suggestionKey === this._activeCrossSwapPreviewKey) || null
      : null;

    let crossPreviewPanelHtml = '';
    if (activePreviewSug) {
      const previewInfo = findCrossSwapCandidateDates({
        owedBy: activePreviewSug.owedBy,
        owedTo: activePreviewSug.owedTo,
        gridRoster: activeData.gridRoster || [],
        engineersList: this.state.engineersList || [],
        year: activeData.year,
        month: activeData.month,
        totalDays: activeData.totalDays,
        lockedCells: activeData.lockedCells || {},
        constraints: this.state.constraints || {}
      });
      const filterMode = this._crossSwapPreviewFilter || 'all';
      const allCands = previewInfo.candidates || [];
      const offCount = allCands.filter(c => c.type === 'off_coverage').length;
      const tradeCount = allCands.filter(c => c.type === 'shift_trade').length;
      const shownCands = filterMode === 'off'
        ? allCands.filter(c => c.type === 'off_coverage')
        : (filterMode === 'trade' ? allCands.filter(c => c.type === 'shift_trade') : allCands);
      const selectedDays = this._crossSwapPreviewSelectedDays instanceof Set ? this._crossSwapPreviewSelectedDays : new Set();
      const maxPick = Math.max(1, activePreviewSug.transferDays || 1);
      const takerFirst = previewInfo.takerName.split(' ')[0] || activePreviewSug.owedTo.name.split(' ')[0];
      const coverFirst = previewInfo.coverName.split(' ')[0] || activePreviewSug.owedBy.name.split(' ')[0];

      const panelActionsHtml = !isViewingLive
        ? `<button type="button" data-open-month-key="${escapeHtml(periodKey)}" class="btn-open-month-for-cross px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black transition cursor-pointer">Open ${escapeHtml(fmtMonthTiny(periodKey))} on Grid to Assign</button>`
        : (shownCands.length > 0 && isAdmin
            ? `<button type="button" id="btnAssignCrossSwapSelected" class="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black disabled:opacity-40 transition cursor-pointer" ${selectedDays.size === 0 ? 'disabled' : ''}>Assign (${selectedDays.size}/${maxPick})</button>`
            : '');

      const candRowsHtml = shownCands.length === 0
        ? `<div class="px-2.5 py-2 text-[11px] text-slate-500 dark:text-slate-400 italic">No unlocked matching swap dates found for this filter in ${escapeHtml(formatPeriodShort(periodKey))}.</div>`
        : `<div class="max-h-44 overflow-y-auto divide-y divide-cyan-200/70 dark:divide-cyan-900/60 bg-white dark:bg-slate-900 rounded-lg border border-cyan-200 dark:border-cyan-800/70">
            ${shownCands.map(c => {
              const checked = selectedDays.has(c.day);
              const typeBadge = c.type === 'off_coverage'
                ? '<span class="px-1 py-px rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[9px] font-black uppercase">OFF Cover</span>'
                : '<span class="px-1 py-px rounded bg-violet-100 dark:bg-violet-950 text-violet-800 dark:text-violet-300 text-[9px] font-black uppercase">Trade</span>';
              const impactBadge = c.level === 'safe'
                ? `<span class="px-1.5 py-px rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[9.5px] font-bold whitespace-nowrap">✓ ${escapeHtml(c.impactLabel)}</span>`
                : `<span class="px-1.5 py-px rounded-full bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 text-[9.5px] font-bold whitespace-nowrap">⚠ ${escapeHtml(c.impactLabel)}</span>`;
              return `
                <label class="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] ${isViewingLive && isAdmin ? 'cursor-pointer hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30' : ''} ${checked ? 'bg-emerald-50/80 dark:bg-emerald-950/25' : ''}">
                  <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                    ${isViewingLive && isAdmin ? `<input type="checkbox" class="chk-cross-cand rounded border-cyan-400 text-emerald-600 focus:ring-cyan-400" data-day="${c.day}" data-max-pick="${maxPick}" ${checked ? 'checked' : ''} />` : ''}
                    <span class="font-mono font-black text-slate-800 dark:text-slate-100 whitespace-nowrap">${escapeHtml(fmtDateShort(c.dateIso))} <span class="font-normal text-slate-500">${escapeHtml(c.weekday)}</span></span>
                    ${typeBadge}
                    <span class="text-slate-700 dark:text-slate-200 font-mono whitespace-nowrap"><strong>${escapeHtml(takerFirst)}</strong>: ${escapeHtml(c.takerBefore)}→<span class="px-1 py-px rounded bg-slate-900 text-yellow-300 text-[9px] font-black">${escapeHtml(c.takerAfter)}</span></span>
                    <span class="text-slate-400">·</span>
                    <span class="text-slate-700 dark:text-slate-200 font-mono whitespace-nowrap"><strong>${escapeHtml(coverFirst)}</strong>: ${escapeHtml(c.coverBefore)}→<strong>${escapeHtml(c.coverAfter)}</strong></span>
                  </div>
                  ${impactBadge}
                </label>
              `;
            }).join('')}
          </div>`;

      crossPreviewPanelHtml = `
        <div class="mt-1.5 p-2 rounded-lg bg-cyan-50/90 dark:bg-slate-800/80 border border-cyan-400/80 dark:border-cyan-700 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-black text-cyan-900 dark:text-cyan-200">Close Chain: ${escapeHtml(takerFirst)} takes ${escapeHtml(previewInfo.takerSwapCode)} (${escapeHtml(coverFirst)} covers)</span>
              <span class="text-slate-500 dark:text-slate-400">· Pick up to ${maxPick}d</span>
              <div class="inline-flex items-center rounded-md border border-cyan-300 dark:border-cyan-800 bg-white/80 dark:bg-slate-900 p-px text-[9.5px] font-bold">
                <button type="button" data-filter="all" class="btn-cross-filter px-1.5 py-0.5 rounded ${filterMode === 'all' ? 'bg-cyan-600 text-white' : 'text-slate-600 dark:text-slate-300'} cursor-pointer">All (${allCands.length})</button>
                <button type="button" data-filter="off" class="btn-cross-filter px-1.5 py-0.5 rounded ${filterMode === 'off' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300'} cursor-pointer">OFF (${offCount})</button>
                <button type="button" data-filter="trade" class="btn-cross-filter px-1.5 py-0.5 rounded ${filterMode === 'trade' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'} cursor-pointer">Trade (${tradeCount})</button>
              </div>
            </div>
            <div class="flex items-center gap-1">
              ${panelActionsHtml}
              <button type="button" id="btnCloseCrossPreview" class="px-1.5 py-1 rounded-md bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold cursor-pointer">Cancel</button>
            </div>
          </div>
          ${candRowsHtml}
        </div>
      `;
    }

    const crossSwapHtml = (cycles.length === 0 && suggestions.length === 0) ? '' : `
      <div class="space-y-1">
        <h4 class="text-[10px] font-black uppercase tracking-wider text-cyan-800 dark:text-cyan-300 flex items-center gap-1">
          <i class="ph-fill ph-git-branch text-xs"></i> Cross-Swaps (${cycles.length + suggestions.length})
        </h4>
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
          ${cycles.map(c => `
            <div class="px-2.5 py-1.5 rounded-lg bg-cyan-50/80 dark:bg-cyan-950/30 border border-cyan-300 dark:border-cyan-800/80 flex items-center justify-between gap-2 text-[11px]" title="${escapeHtml(c.fullSummary)}">
              <div class="flex items-center gap-1.5 min-w-0 truncate">
                <span class="px-1.5 py-px rounded bg-cyan-600 text-white text-[9px] font-black uppercase shrink-0">${c.length}w OK</span>
                <span class="font-bold text-slate-900 dark:text-white truncate">${escapeHtml(c.summary)}</span>
              </div>
              <span class="text-[9.5px] text-cyan-800 dark:text-cyan-300 font-semibold shrink-0">Auto-balanced</span>
            </div>
          `).join('')}
          ${suggestions.map((sug, sIdx) => {
            const chainExplain = sug.chainEdges.map(e => `${e.from.name.split(' ')[0]}→${e.to.name.split(' ')[0]}`).join(' & ');
            const isActivePrev = this._activeCrossSwapPreviewKey === sug.suggestionKey;
            const sugBtns = isAdmin ? `
              <button type="button" data-sug-idx="${sIdx}" class="btn-preview-cross-sug px-2 py-0.5 rounded-md ${isActivePrev ? 'bg-slate-800 dark:bg-cyan-300 text-white dark:text-slate-950' : 'bg-cyan-600 hover:bg-cyan-500 text-white'} text-[10px] font-black whitespace-nowrap inline-flex items-center gap-1 transition cursor-pointer shrink-0" title="Preview & assign dates to close ${escapeHtml(chainExplain)}">
                <i class="ph ph-calendar-check"></i> ${isActivePrev ? 'Hide Preview' : 'Preview & Assign'}
              </button>
            ` : '';
            return `
              <div class="px-2.5 py-1.5 rounded-lg bg-cyan-50/60 dark:bg-cyan-950/25 border ${isActivePrev ? 'border-cyan-600 ring-1 ring-cyan-400/60' : 'border-dashed border-cyan-400 dark:border-cyan-700'} flex items-center justify-between gap-2 text-[11px]" title="Chain: ${escapeHtml(sug.chainFull)} · Clears ${escapeHtml(chainExplain)} (${sug.transferDays}d)">
                <div class="flex flex-wrap items-center gap-1 min-w-0">
                  <span class="px-1 py-px rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 text-[9px] font-black uppercase">Try</span>
                  <strong class="text-slate-900 dark:text-white">${escapeHtml(sug.owedBy.name.split(' ')[0])}→${escapeHtml(sug.owedTo.name.split(' ')[0])}</strong>
                  <span class="px-1 py-px rounded bg-cyan-600/15 text-cyan-900 dark:text-cyan-200 font-mono text-[9.5px] font-black">${sug.transferDays}d</span>
                  <span class="text-[10px] text-slate-500 dark:text-slate-400 truncate">(${escapeHtml(sug.chainShort)})</span>
                </div>
                ${sugBtns}
              </div>
            `;
          }).join('')}
        </div>
        ${crossPreviewPanelHtml}
      </div>
    `;

    // Settled Carry-ins (ultra-slim single-line chips)
    const settledHtml = ledger.carriedInSettled.length === 0 ? '' : `
      <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
        <span class="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Settled (${ledger.carriedInSettled.length}):</span>
        ${ledger.carriedInSettled.map(ci => `
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
            <span class="line-through">${escapeHtml(String(ci.owed_by_name || '').split(' ')[0])}→${escapeHtml(String(ci.owed_to_name || '').split(' ')[0])} (${ci.days_count}d ${escapeHtml(fmtMonthTiny(ci.from_month))})</span>
            ${isAdmin ? `<button type="button" data-reopen-carry-id="${escapeHtml(ci.carry_id)}" class="btn-reopen-carry text-indigo-700 dark:text-indigo-300 font-bold underline cursor-pointer">Undo</button>` : ''}
          </span>
        `).join('')}
      </div>
    `;

    // Side-by-Side Paired Swap Dates Log (dense table)
    const pairedRows = ledger.pairedRows || [];
    const renderLegDate = (leg) => {
      if (!leg) return '—';
      if (leg.isCarryIn) {
        return `${escapeHtml(fmtMonthTiny(leg.fromMonth))} <span class="text-[8.5px] text-indigo-600 dark:text-indigo-400 font-sans font-bold">(In)</span>`;
      }
      return `${escapeHtml(fmtDateShort(leg.dateIso))}${leg.isLocked ? '🔒' : ''}`;
    };

    const pairedLogHtml = pairedRows.length === 0 ? `
      <div class="px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-center text-[11px] text-slate-500 dark:text-slate-400">
        No swap shift codes (SW*) found for ${escapeHtml(formatPeriodShort(periodKey))}.
      </div>
    ` : `
      <div class="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
        <table class="w-full text-left text-[11px] border-collapse">
          <thead>
            <tr class="bg-slate-100/90 dark:bg-slate-800/90 text-[9px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
              <th colspan="4" class="px-2 py-1 font-black text-indigo-700 dark:text-indigo-300 border-r border-slate-300 dark:border-slate-600">Given Swap</th>
              <th colspan="4" class="px-2 py-1 font-black text-emerald-700 dark:text-emerald-300">Return / Balance</th>
            </tr>
            <tr class="bg-slate-50 dark:bg-slate-800/60 text-[9.5px] uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
              <th class="px-2 py-1 font-black whitespace-nowrap">Date</th>
              <th class="px-2 py-1 font-black">Engineer</th>
              <th class="px-2 py-1 font-black">Code</th>
              <th class="px-2 py-1 font-black border-r border-slate-300 dark:border-slate-600">Covered By</th>
              <th class="px-2 py-1 font-black whitespace-nowrap">Return</th>
              <th class="px-2 py-1 font-black">By</th>
              <th class="px-2 py-1 font-black">Code</th>
              <th class="px-2 py-1 font-black text-right">Status</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
            ${pairedRows.map(row => {
              const l = row.left;
              const r = row.right;
              const rowClass = row.matchType === 'cross_swap'
                ? 'bg-cyan-50/45 dark:bg-cyan-950/20 hover:bg-cyan-50/80 dark:hover:bg-cyan-950/35'
                : row.matchType === 'pending'
                  ? 'bg-amber-50/60 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/35'
                  : row.matchType === 'unmapped'
                    ? 'bg-rose-50/60 dark:bg-rose-950/20 hover:bg-rose-50 dark:hover:bg-rose-950/35'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50';

              let statusBadge = '';
              if (row.matchType === 'direct') {
                statusBadge = '<span class="px-1.5 py-px rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[9.5px] font-bold">OK</span>';
              } else if (row.matchType === 'cross_swap') {
                statusBadge = `<span class="px-1.5 py-px rounded-full bg-cyan-100 dark:bg-cyan-950 text-cyan-800 dark:text-cyan-300 text-[9.5px] font-bold" title="${escapeHtml(row.cycleSummary)}">Cross ${row.cycleLength}w</span>`;
              } else if (row.matchType === 'pending') {
                statusBadge = row.carriedOutDoc
                  ? `<span class="px-1.5 py-px rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[9.5px] font-bold">→ ${escapeHtml(nextTiny)}</span>`
                  : '<span class="px-1.5 py-px rounded-full bg-amber-200 dark:bg-amber-900/70 text-amber-950 dark:text-amber-200 text-[9.5px] font-black">Pending</span>';
              } else {
                statusBadge = '<span class="px-1.5 py-px rounded-full bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 text-[9.5px] font-black">Unmapped</span>';
              }

              const rightCells = r ? `
                <td class="px-2 py-1 font-mono font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">${renderLegDate(r)}</td>
                <td class="px-2 py-1 font-bold text-slate-900 dark:text-white whitespace-nowrap">${escapeHtml(r.takerName)}</td>
                <td class="px-2 py-1"><span class="px-1 py-px rounded bg-slate-900 text-yellow-300 font-mono text-[9.5px] font-black">${escapeHtml(r.code)}</span></td>
              ` : `
                <td colspan="3" class="px-2 py-1 italic text-[10px] ${row.matchType === 'unmapped' ? 'text-rose-700 dark:text-rose-300' : 'text-amber-800 dark:text-amber-300'}">
                  ${row.matchType === 'unmapped'
                    ? (l.isSelf ? 'Self-ref — fix required' : 'Unknown swap code')
                    : (row.carriedOutDoc
                        ? `Carried → ${escapeHtml(nextTiny)} (${escapeHtml(l.coverName.split(' ')[0])})`
                        : `Awaiting ${escapeHtml(l.coverName.split(' ')[0])}`)}
                </td>
              `;

              return `
                <tr class="${rowClass}">
                  <td class="px-2 py-1 font-mono font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">${renderLegDate(l)}</td>
                  <td class="px-2 py-1 font-bold text-slate-900 dark:text-white whitespace-nowrap">${escapeHtml(l.takerName)}</td>
                  <td class="px-2 py-1"><span class="px-1 py-px rounded bg-slate-900 text-yellow-300 font-mono text-[9.5px] font-black">${escapeHtml(l.code)}</span></td>
                  <td class="px-2 py-1 text-slate-700 dark:text-slate-300 whitespace-nowrap border-r border-slate-200 dark:border-slate-700">${escapeHtml(l.coverName)}</td>
                  ${rightCells}
                  <td class="px-2 py-1 text-right whitespace-nowrap">${statusBadge}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    body.innerHTML = `
      ${emptyMonthNotice}
      ${kpiHtml}
      <div class="space-y-1">
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1">
            <i class="ph-fill ph-warning-circle text-xs"></i> Pending (${ledger.pendingCount})
          </h4>
        </div>
        ${pendingCardsHtml}
      </div>
      ${crossSwapHtml}
      ${settledHtml}
      <div class="space-y-1">
        <h4 class="text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1">
          <i class="ph ph-columns text-xs"></i> Swap Dates Log (${pairedRows.length})
        </h4>
        ${pairedLogHtml}
      </div>
    `;
    triggerReveal(body);

    // Wire action buttons inside modal body
    body.querySelectorAll('.btn-carry-pair').forEach(btn => {
      btn.addEventListener('click', async () => {
        const pair = ledger.pendingPairs[Number(btn.dataset.carryPairIdx)];
        if (!pair) return;
        btn.disabled = true;
        await this.carryForwardPendingPair(pair);
      });
    });
    body.querySelectorAll('.btn-preview-cross-sug').forEach(btn => {
      btn.addEventListener('click', () => {
        const sug = ledger.crossSwapSuggestions[Number(btn.dataset.sugIdx)];
        if (!sug) return;
        if (this._activeCrossSwapPreviewKey === sug.suggestionKey) {
          this._activeCrossSwapPreviewKey = null;
          this._crossSwapPreviewSelectedDays = new Set();
        } else {
          this._activeCrossSwapPreviewKey = sug.suggestionKey;
          this._crossSwapPreviewFilter = 'all';
          this._crossSwapPreviewSelectedDays = new Set();
        }
        this.renderSwapDataModal(periodKey, activeData);
      });
    });
    const btnCloseCrossPrev = body.querySelector('#btnCloseCrossPreview');
    if (btnCloseCrossPrev) {
      btnCloseCrossPrev.addEventListener('click', () => {
        this._activeCrossSwapPreviewKey = null;
        this._crossSwapPreviewSelectedDays = new Set();
        this.renderSwapDataModal(periodKey, activeData);
      });
    }
    body.querySelectorAll('.btn-cross-filter').forEach(btn => {
      btn.addEventListener('click', () => {
        this._crossSwapPreviewFilter = btn.dataset.filter || 'all';
        this.renderSwapDataModal(periodKey, activeData);
      });
    });
    body.querySelectorAll('.chk-cross-cand').forEach(chk => {
      chk.addEventListener('change', () => {
        if (!(this._crossSwapPreviewSelectedDays instanceof Set)) {
          this._crossSwapPreviewSelectedDays = new Set();
        }
        const day = Number(chk.dataset.day);
        const maxPick = Math.max(1, Number(chk.dataset.maxPick) || 1);
        if (chk.checked) {
          if (this._crossSwapPreviewSelectedDays.size >= maxPick) {
            // Keep selection capped at maxPick (replace oldest selection for effortless UX)
            const first = this._crossSwapPreviewSelectedDays.values().next().value;
            this._crossSwapPreviewSelectedDays.delete(first);
          }
          this._crossSwapPreviewSelectedDays.add(day);
        } else {
          this._crossSwapPreviewSelectedDays.delete(day);
        }
        this.renderSwapDataModal(periodKey, activeData);
      });
    });
    const btnAssignCross = body.querySelector('#btnAssignCrossSwapSelected');
    if (btnAssignCross && activePreviewSug) {
      btnAssignCross.addEventListener('click', () => {
        this.assignCrossSwapInGrid(activePreviewSug);
      });
    }
    body.querySelectorAll('.btn-open-month-for-cross').forEach(btn => {
      btn.addEventListener('click', async () => {
        const targetKey = btn.dataset.openMonthKey;
        if (!targetKey) return;
        const keepSugKey = this._activeCrossSwapPreviewKey;
        btn.disabled = true;
        if (this.dom.monthSelect) {
          this.dom.monthSelect.value = targetKey;
        }
        const parsedTarget = parsePeriodKey(targetKey);
        await this.loadGridRosterForPeriod(parsedTarget.year, parsedTarget.month);
        if (typeof this.renderRoster === 'function') this.renderRoster();
        this._swapModalPeriodKey = targetKey;
        this._activeCrossSwapPreviewKey = keepSugKey;
        this._crossSwapPreviewSelectedDays = new Set();
        this._updateSwapModalStatusBadge(true, this.state.currentRosterStatus);
        this.renderSwapDataModal(targetKey);
        this.showToast(`Opened ${formatPeriodShort(targetKey)} on grid — select date(s) to assign cross-swap.`);
      });
    });
    body.querySelectorAll('.btn-delete-carry').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        await this.updateSwapCarryStatus(btn.dataset.deleteCarryId, 'delete');
      });
    });
    body.querySelectorAll('.btn-settle-carry').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        await this.updateSwapCarryStatus(btn.dataset.settleCarryId, 'settled');
      });
    });
    body.querySelectorAll('.btn-reopen-carry').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        await this.updateSwapCarryStatus(btn.dataset.reopenCarryId, 'pending');
      });
    });
    body.querySelectorAll('.btn-apply-orphan-map').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.unmappedIdx);
        const ev = ledger.unmappedSwaps[idx];
        const sel = body.querySelector(`.sel-map-orphan[data-unmapped-idx="${idx}"]`);
        const chosenCode = sel ? sel.value : '';
        if (!ev || !chosenCode) {
          this.showToast('Please select an engineer or Convert to OFF first.', 'error');
          return;
        }
        this.resolveUnmappedSwapCell(ev.engIndex, ev.dayIndex, chosenCode);
      });
    });
  }

  async openRecoveryModal() {
    if (!this.dom.recoveryModal) return;

    this._recoveryDetailCache = new Map();
    this.showRecoveryListView();

    const val = this.dom.monthSelect ? this.dom.monthSelect.value : `${this.state.currentYear}-${String(this.state.currentMonth).padStart(2, '0')}`;
    const selectedOption = this.dom.monthSelect?.options[this.dom.monthSelect.selectedIndex];
    const monthText = selectedOption ? selectedOption.text : val;

    if (this.dom.recoveryModalPeriodLabel) {
      this.dom.recoveryModalPeriodLabel.textContent = `Last 5 auto-saved recovery points for ${monthText}`;
    }

    this.dom.recoveryModal.classList.remove('hidden');
    if (this.dom.recoverySnapshotsLoading) this.dom.recoverySnapshotsLoading.classList.remove('hidden');
    if (this.dom.recoverySnapshotsEmpty) this.dom.recoverySnapshotsEmpty.classList.add('hidden');
    if (this.dom.recoverySnapshotsList) this.dom.recoverySnapshotsList.innerHTML = '';

    const rawBackups = await this.atlasService.getRosterBackups(val);
    const backups = Array.isArray(rawBackups) ? rawBackups.slice(0, 5) : [];

    if (this.dom.recoverySnapshotsLoading) this.dom.recoverySnapshotsLoading.classList.add('hidden');

    if (backups.length === 0) {
      if (this.dom.recoverySnapshotsEmpty) this.dom.recoverySnapshotsEmpty.classList.remove('hidden');
      return;
    }

    if (this.dom.recoverySnapshotsList) {
      this.dom.recoverySnapshotsList.innerHTML = backups.map((b, idx) => {
        const ts = this.formatBackupTimestamp(b);
        const engCount = b.total_engineers || (b.document?.engineers?.length || 0);
        const reason = b.reason || 'Auto-saved before overwrite';
        const publisher = b.published_by || 'Admin';
        return `
          <div class="flex flex-wrap items-center justify-between gap-2.5 p-3.5 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100/90 dark:hover:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 transition">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 flex items-center justify-center font-bold text-sm shrink-0">
                <i class="ph ph-clock-counter-clockwise"></i>
              </div>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <p class="text-xs font-extrabold text-slate-900 dark:text-white">${escapeHtml(ts.formatted)}</p>
                  ${ts.relative ? `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">${escapeHtml(ts.relative)}</span>` : ''}
                  ${idx === 0 ? `<span class="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-amber-200/80 text-amber-900">Latest</span>` : ''}
                </div>
                <p class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${escapeHtml(reason)} • By <span class="font-semibold text-slate-700 dark:text-slate-200">${escapeHtml(publisher)}</span> • <span class="font-semibold text-slate-700 dark:text-slate-200">${engCount} Engineers</span></p>
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-backup-idx="${idx}" class="btn-preview-snapshot px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-100 border border-slate-300 dark:border-slate-600 text-xs font-bold flex items-center gap-1 shadow-xs transition cursor-pointer" title="Preview shifts and diff vs current live grid">
                <i class="ph ph-eye"></i> Preview
              </button>
              <button type="button" data-backup-idx="${idx}" class="btn-export-snapshot px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold flex items-center gap-1 shadow-xs transition cursor-pointer" title="Export this snapshot to styled Excel (.xlsx)">
                <i class="ph ph-file-xls"></i> Excel
              </button>
              <button type="button" data-backup-idx="${idx}" class="btn-restore-snapshot px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 shadow-sm transition cursor-pointer">
                <i class="ph ph-arrow-counter-clockwise"></i> Restore
              </button>
            </div>
          </div>
        `;
      }).join('');
      triggerReveal(this.dom.recoverySnapshotsList);

      this.dom.recoverySnapshotsList.querySelectorAll('.btn-preview-snapshot').forEach(btn => {
        btn.addEventListener('click', () => {
          const b = backups[Number(btn.dataset.backupIdx)];
          if (b) this.openRecoveryPreview(val, b);
        });
      });

      this.dom.recoverySnapshotsList.querySelectorAll('.btn-export-snapshot').forEach(btn => {
        btn.addEventListener('click', async () => {
          const b = backups[Number(btn.dataset.backupIdx)];
          if (b) await this.exportRecoverySnapshotToExcel(val, b, null, btn);
        });
      });

      this.dom.recoverySnapshotsList.querySelectorAll('.btn-restore-snapshot').forEach(btn => {
        btn.addEventListener('click', async () => {
          const b = backups[Number(btn.dataset.backupIdx)];
          if (!b) return;
          const ts = this.formatBackupTimestamp(b);
          await this.executeRestoreRecoverySnapshot(val, b.backup_id, ts.formatted);
        });
      });
    }
  }

  // --- Live Server Diagnostics & Terminal Logs Modal ---

  openLogsModal() {
    if (!this.dom.logsModal) return;
    this.dom.logsModal.classList.remove('hidden');
    this.refreshLogs(true);

    if (this._logsInterval) clearInterval(this._logsInterval);
    this._logsInterval = setInterval(() => {
      if (this.dom.logsAutoRefreshCheckbox && this.dom.logsAutoRefreshCheckbox.checked && !this.dom.logsModal.classList.contains('hidden')) {
        this.refreshLogs(false);
      }
    }, 3000);
  }

  closeLogsModal() {
    if (this.dom.logsModal) this.dom.logsModal.classList.add('hidden');
    if (this._logsInterval) {
      clearInterval(this._logsInterval);
      this._logsInterval = null;
    }
  }

  async refreshLogs(showLoading = false) {
    if (!this.dom.logsList) return;
    if (showLoading && this.dom.logsLoadingIndicator && (!this._cachedLogs || this._cachedLogs.length === 0)) {
      this.dom.logsLoadingIndicator.classList.remove('hidden');
      if (this.dom.logsEmptyNotice) this.dom.logsEmptyNotice.classList.add('hidden');
    }

    const data = await this.atlasService.getServerLogs();
    if (this.dom.logsLoadingIndicator) this.dom.logsLoadingIndicator.classList.add('hidden');

    if (data && data.version && this.dom.logsServerVersionBadge) {
      this.dom.logsServerVersionBadge.textContent = `v${data.version}`;
    }

    const rawLogs = (data && Array.isArray(data.logs)) ? data.logs : [];
    this._cachedLogs = rawLogs;
    this.filterLogs();
  }

  filterLogs() {
    if (!this.dom.logsList) return;
    const filter = (this.dom.logsSearchInput ? this.dom.logsSearchInput.value : '').trim().toLowerCase();
    const allLogs = this._cachedLogs || [];
    const matched = filter ? allLogs.filter(l => l.toLowerCase().includes(filter)) : allLogs;

    if (this.dom.logsCountLabel) {
      this.dom.logsCountLabel.textContent = `${matched.length} of ${allLogs.length} entries`;
    }

    if (matched.length === 0) {
      if (this.dom.logsEmptyNotice) this.dom.logsEmptyNotice.classList.remove('hidden');
      this.dom.logsList.innerHTML = '';
      return;
    }

    if (this.dom.logsEmptyNotice) this.dom.logsEmptyNotice.classList.add('hidden');

    this.dom.logsList.innerHTML = matched.map(line => {
      let colorClass = 'text-slate-300';
      if (line.includes('ERROR') || line.includes('Failed') || line.includes('HTTP 500') || line.includes('HTTP 404')) {
        colorClass = 'text-red-400 font-semibold';
      } else if (line.includes('✅') || line.includes('OK') || line.includes('HTTP 200') || line.includes('HTTP 201') || line.includes('Successfully')) {
        colorClass = 'text-emerald-400';
      } else if (line.includes('WARNING') || line.includes('HTTP 429') || line.includes('Notice') || line.includes('⚠️')) {
        colorClass = 'text-amber-400';
      } else if (line.includes('SMTP') || line.includes('DISPATCH') || line.includes('RESEND')) {
        colorClass = 'text-cyan-400';
      } else if (line.includes('ATLAS') || line.includes('MONGODB')) {
        colorClass = 'text-purple-300';
      } else if (line.includes('GATEWAY') || line.includes('SYSTEM') || line.includes('RENDER')) {
        colorClass = 'text-blue-400 font-semibold';
      }

      const escaped = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<div class="py-0.5 px-1.5 rounded hover:bg-slate-900 transition font-mono text-[11.5px] whitespace-pre-wrap break-all ${colorClass}">${escaped}</div>`;
    }).join('');

    // Auto-scroll to bottom of terminal if user is monitoring live
    if (this.dom.logsTerminalContainer) {
      this.dom.logsTerminalContainer.scrollTop = this.dom.logsTerminalContainer.scrollHeight;
    }
  }

  copyLogs() {
    const allLogs = this._cachedLogs || [];
    if (allLogs.length === 0) {
      this.showToast('No logs to copy.');
      return;
    }
    const text = allLogs.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        this.showToast('📋 Copied server logs to clipboard!');
      }).catch(() => {
        prompt('Copy logs below:', text);
      });
    } else {
      prompt('Copy logs below:', text);
    }
  }

  async clearServerLogs() {
    if (!confirm('Are you sure you want to clear the server log buffer?')) return;
    const res = await this.atlasService.clearServerLogs();
    if (res && res.success) {
      this._cachedLogs = [];
      this.filterLogs();
      this.showToast('🧹 Server logs cleared successfully.');
    } else {
      alert('Failed to clear server logs.');
    }
  }

  // --- Operational Policies Atlas Sync ---

  async syncConstraintsFromAtlas() {
    try {
      const remote = await this.atlasService.getConstraints();
      if (remote && typeof remote === 'object') {
        this.state.constraints = { ...this.state.constraints, ...remote };
        this.saveConstraints();
        this.updateActiveRulesBanner();
        if (typeof this.renderDailyCoverage === 'function') this.renderDailyCoverage();
      }
    } catch (e) {
      console.warn('Failed to sync constraints from Database:', e);
    }
  }



  // --- Settings Modals & Multi-Key Pool Manager ---

  getAdminAuthHeaders(extra = {}) {
    if (this.atlasService && typeof this.atlasService.getAuthHeaders === 'function') {
      return this.atlasService.getAuthHeaders(extra);
    }
    const token = (typeof localStorage !== 'undefined' && (localStorage.getItem('rosterx_auth_token') || localStorage.getItem('rosterx_token'))) ||
                  (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('rosterx_auth_token')) || '';
    const headers = { 'Accept': 'application/json', ...extra };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  async openGeminiSettings() {
    this.dom.geminiSettingsModal.classList.remove('hidden');
    await this.fetchGeminiPoolSettings();
  }

  async fetchGeminiPoolSettings() {
    try {
      const headers = this.getAdminAuthHeaders();
      const resp = await fetch('/api/admin/ai-settings', { headers });
      if (resp.status === 401) {
        this.showToast('Authentication required. Please log in as Admin.');
        this.renderGeminiKeyPool();
        return;
      }
      if (resp.ok) {
        const data = await resp.json();
        if (data.success) {
          this.geminiPoolKeys = data.keys || [];
          if (this.dom.geminiModelSelect && data.selected_model) {
            this.dom.geminiModelSelect.value = data.selected_model;
          }
          this.renderGeminiKeyPool();
          return;
        }
      }
      this.renderGeminiKeyPool();
    } catch (e) {
      console.warn('Failed to load Gemini pool settings:', e);
      this.renderGeminiKeyPool();
    }
  }

  renderGeminiKeyPool() {
    if (!this.dom.geminiKeyListContainer) return;
    const container = this.dom.geminiKeyListContainer;
    container.innerHTML = '';

    const count = (this.geminiPoolKeys || []).length;
    if (this.dom.geminiKeyPoolCountBadge) {
      this.dom.geminiKeyPoolCountBadge.textContent = `${count} Key${count === 1 ? '' : 's'}`;
    }

    if (count === 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.id = 'geminiKeyListEmpty';
      emptyDiv.className = 'text-slate-400 dark:text-slate-400 text-center py-4 italic text-xs';
      emptyDiv.textContent = 'No API keys configured. Add one below to enable RosterX Assistant.';
      container.appendChild(emptyDiv);
      return;
    }

    this.geminiPoolKeys.forEach((k, idx) => {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between p-2.5 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-200/80 dark:border-white/10 shadow-2xs hover:border-purple-300 dark:hover:border-purple-500/40 transition backdrop-blur-xs';
      row.innerHTML = `
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-7 h-7 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center text-xs font-bold shrink-0 border border-purple-200/50 dark:border-purple-800/40">
            <i class="ph ph-key"></i>
          </div>
          <div class="min-w-0">
            <span class="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100 truncate block">${escapeHtml(k.masked || '****')}</span>
            <span class="text-[10px] text-slate-400 dark:text-slate-400">(${k.length || 39} chars)</span>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <span id="keyStatusBadge_${idx}" class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-white/10">
            Active
          </span>
          <button class="btnDeleteGeminiKey text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer" data-index="${idx}" title="Remove Key">
            <i class="ph ph-trash text-sm"></i>
          </button>
        </div>
      `;
      const delBtn = row.querySelector('.btnDeleteGeminiKey');
      if (delBtn) {
        delBtn.addEventListener('click', () => this.removeGeminiKeyFromPool(idx));
      }
      container.appendChild(row);
    });
  }

  async addGeminiKeyToPool() {
    if (!this.dom.geminiNewKeyInput) return;
    const newKey = this.dom.geminiNewKeyInput.value.trim();
    if (!newKey) {
      this.showToast('Please paste a valid Gemini API key.');
      return;
    }

    const token = (typeof localStorage !== 'undefined' && (localStorage.getItem('rosterx_auth_token') || localStorage.getItem('rosterx_token'))) ||
                  (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('rosterx_auth_token')) || '';
    if (!token) {
      this.showToast('Authentication required. Please log in as Admin.');
      return;
    }

    try {
      const resp = await fetch('/api/admin/ai-settings', {
        method: 'POST',
        headers: this.getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'add_key',
          key: newKey,
          selected_model: this.dom.geminiModelSelect ? this.dom.geminiModelSelect.value : 'gemini-3.8-flash'
        })
      });
      const data = await resp.json();
      if (resp.status === 401) {
        this.showToast('Authentication required. Please log in.');
        return;
      }
      if (resp.ok && data.success) {
        this.dom.geminiNewKeyInput.value = '';
        this.geminiPoolKeys = data.keys || [];
        this.renderGeminiKeyPool();
        this.showToast(data.message || 'API key added to pool.');
      } else {
        this.showToast(data.message || 'Failed to add key.');
      }
    } catch (e) {
      this.showToast('Error adding API key: ' + e.message);
    }
  }

  async removeGeminiKeyFromPool(index) {
    if (!confirm('Are you sure you want to remove this API key from the active pool?')) return;
    try {
      const resp = await fetch('/api/admin/ai-settings', {
        method: 'POST',
        headers: this.getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'remove_key',
          index: index,
          selected_model: this.dom.geminiModelSelect ? this.dom.geminiModelSelect.value : 'gemini-3.8-flash'
        })
      });
      const data = await resp.json();
      if (resp.status === 401) {
        this.showToast('Authentication required. Please log in.');
        return;
      }
      if (resp.ok && data.success) {
        this.geminiPoolKeys = data.keys || [];
        this.renderGeminiKeyPool();
        this.showToast(data.message || 'API key removed.');
      } else {
        this.showToast(data.message || 'Failed to remove key.');
      }
    } catch (e) {
      this.showToast('Error removing API key: ' + e.message);
    }
  }

  async testAllGeminiKeys() {
    if (!this.geminiPoolKeys || this.geminiPoolKeys.length === 0) {
      this.showToast('No API keys in pool to test.');
      return;
    }

    const testBtn = this.dom.btnTestGeminiKeys;
    if (testBtn) {
      testBtn.disabled = true;
      testBtn.innerHTML = '<i class="ph ph-spinner animate-spin text-purple-600"></i> Testing Pool...';
    }

    try {
      const resp = await fetch('/api/admin/ai-settings', {
        method: 'POST',
        headers: this.getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'test_keys',
          selected_model: this.dom.geminiModelSelect ? this.dom.geminiModelSelect.value : 'gemini-3.8-flash'
        })
      });
      const data = await resp.json();
      if (resp.status === 401) {
        this.showToast('Authentication required. Please log in.');
        return;
      }
      if (resp.ok && data.success && data.results) {
        let healthyCount = 0;
        data.results.forEach((res) => {
          const badge = document.getElementById(`keyStatusBadge_${res.id}`);
          if (badge) {
            if (res.status === 'healthy') {
              healthyCount++;
              badge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40';
              badge.textContent = 'Healthy (200)';
            } else if (res.status === 'quota_exhausted') {
              badge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/40';
              badge.textContent = 'Quota Limit (429)';
            } else {
              badge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/40';
              badge.textContent = 'Invalid / Error';
            }
          }
        });
        this.showToast(`Key Pool Tested: ${healthyCount}/${data.results.length} Healthy`);
      } else {
        this.showToast(data.message || 'Key testing completed.');
      }
    } catch (e) {
      this.showToast('Error testing keys: ' + e.message);
    } finally {
      if (testBtn) {
        testBtn.disabled = false;
        testBtn.innerHTML = '<i class="ph ph-activity text-purple-600"></i> Test All Keys';
      }
    }
  }

  async saveGeminiSettings() {
    const selectedModel = this.dom.geminiModelSelect ? this.dom.geminiModelSelect.value : 'gemini-3.8-flash';
    try {
      const resp = await fetch('/api/admin/ai-settings', {
        method: 'POST',
        headers: this.getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'save_settings',
          selected_model: selectedModel
        })
      });
      const data = await resp.json();
      if (resp.status === 401) {
        this.showToast('Authentication required. Please log in.');
        return;
      }
      if (resp.ok && data.success) {
        this.showToast('AI Settings and Model saved to MongoDB Atlas.');
      }
    } catch (e) {
      console.warn('Error saving model selection:', e);
    }

    if (this.aiEngine) {
      this.aiEngine.saveModel(selectedModel);
    }
    this.dom.geminiSettingsModal.classList.add('hidden');
    if (this.aiAssistant && typeof this.aiAssistant.updateModelDisplay === 'function') {
      this.aiAssistant.updateModelDisplay();
    }
  }



  openAtlasConfig() {

    if (!this.dom.atlasConfigModal) return;

    const cfg = this.atlasService.config;

    const defaultApiUrl = `${window.location.origin}/api`;

    if (this.dom.atlasUriInput) {

      this.dom.atlasUriInput.value = cfg.mongoUri || '';

    }

    this.dom.atlasEndpointInput.value = cfg.endpointUrl || defaultApiUrl;

    this.dom.atlasApiKeyInput.value = cfg.apiKey || '';

    this.dom.atlasClusterInput.value = cfg.clusterName || 'Cluster0';

    this.dom.atlasDatabaseInput.value = cfg.database || 'rosterx';

    this.dom.atlasTestFeedback.classList.add('hidden');

    this.dom.atlasConfigModal.classList.remove('hidden');

  }



  saveAtlasConfig() {

    this.atlasService.saveConfig({

      mongoUri: this.dom.atlasUriInput ? this.dom.atlasUriInput.value.trim() : '',

      endpointUrl: this.dom.atlasEndpointInput.value.trim() || `${window.location.origin}/api`,

      apiKey: this.dom.atlasApiKeyInput.value.trim(),

      clusterName: this.dom.atlasClusterInput.value.trim(),

      database: this.dom.atlasDatabaseInput.value.trim()

    });

    this.dom.atlasConfigModal.classList.add('hidden');

    this.showToast('Atlas configuration saved.');

  }



  async testAtlasConnection() {

    const fb = this.dom.atlasTestFeedback;

    fb.classList.remove('hidden');

    fb.className = 'p-2 rounded text-xs bg-blue-50 text-blue-800';

    fb.textContent = 'Testing connection to MongoDB Atlas...';



    this.atlasService.config.endpointUrl = this.dom.atlasEndpointInput.value.trim() || `${window.location.origin}/api`;

    this.atlasService.config.apiKey = this.dom.atlasApiKeyInput.value.trim();

    this.atlasService.config.clusterName = this.dom.atlasClusterInput.value.trim();

    this.atlasService.config.database = this.dom.atlasDatabaseInput.value.trim();



    const res = await this.atlasService.testConnection();

    if (res.success) {

      fb.className = 'p-2 rounded text-xs bg-emerald-50 text-emerald-800 font-semibold';

      fb.textContent = '✅ ' + (res.message || 'Atlas Cluster0 Connected & Verified!');

    } else {

      fb.className = 'p-2 rounded text-xs bg-amber-50 text-amber-800';

      fb.textContent = '⚠️ ' + res.message;

    }

  }

}



// Global bootstrap

window.openImportModal = () => {

  if (window.rosterApp && window.rosterApp.openImportModal) {

    window.rosterApp.openImportModal();

  }

};



const bootstrapRosterApp = () => {
  if (!window.rosterApp) {
    window.rosterApp = new RosterXApp();
    window.rosterApp.init();
  }
};

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootstrapRosterApp);
} else {
  bootstrapRosterApp();
}



// Event Delegation Fallback for Import Data Modal

document.addEventListener('click', (e) => {

  const btn = e.target.closest('#btnOpenImportModal');

  if (btn) {

    e.preventDefault();

    if (window.rosterApp && window.rosterApp.openImportModal) {

      window.rosterApp.openImportModal();

    }

  }

});

