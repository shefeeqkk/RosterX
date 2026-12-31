/**
 * RosterX Web UI v2 — Full-Parity Monthly Roster Matrix Tab
 *
 * Features restored 1:1 with legacy Roster Matrix inside the v2 SaaS shell:
 * - Tight gapless spreadsheet grid (0px inner gap, 1px hairline borders) with classic high-contrast NOC solid fills
 * - Grouped 3-row toolbar:
 *   1. Primary: Month stepper (◀ select ▶), DRAFT/PUBLISHED badge, member search, Save Draft, Publish
 *   2. Actions: Generator (Baseline/Night), Swap Data + pending badge (swapLedger.js), Import Excel w/ template,
 *      Export 3-mode (Month Grid XLSX, App Sheet XLSX, Month Grid PNG), Snapshots, Undo/Redo (Ctrl+Z/Y), Clear Grid, Fullscreen
 *   3. Filter Bar: All Shifts, SW/OFF/NS/L focus preset, individual shift pills
 * - Drag-to-select bulk shift apply + Cell Lock (🔒) toggle + SW* covering partner tooltips
 * - Sticky bottom staffing summary bar (FS, SS, NS, DAY counts + threshold warnings)
 */

import { apiGet, apiPost } from './api.js';
import { getIstNow, monthLabel, populatePeriodSelect } from './dateUtils.js';
import { resolveEngineerBySwapCode } from './constants.js';
import { computeMonthSwapLedger, getNextPeriodKey, getPrevPeriodKey } from './swapLedger.js';
import {
  emptyStateHtml,
  escapeHtml,
  isWorkingShift,
  openModal,
  shiftBadgeHtml,
  shiftCategory,
  showToast
} from './ui.js';

const SHIFT_OPTIONS = ['FS', 'FG', 'G', 'SG', 'SS', 'NS', 'OFF', 'L'];

export class MatrixTab {
  constructor(app, { readOnly = false } = {}) {
    this.app = app;
    this.readOnly = readOnly;
    this.el = null;
    this.shiftFilter = 'ALL'; // 'ALL' | 'FOCUS' | 'FS' | 'FG' | ...
    this.memberQuery = '';
    this.fullscreen = false;
    this.undoStack = [];
    this.redoStack = [];
    this.lockedCells = {}; // { [name]: { [day]: true } }
    this.selectedCells = new Set(); // "rowIdx:day"
    this.isDragging = false;
    this.dragRowIdx = null;
    this.lastLedger = null;
    this.carryIn = [];
    this.carryOut = [];
    this.rosterStatus = 'published';
    this.keyHandlerBound = false;
  }

  mount(container) {
    this.el = container;
    this.el.innerHTML = `
      <div class="rx-card rx-card-tight rx-matrix-chrome rx-matrix-toolbar">
        <!-- Row 1: Primary Month Navigation & Save/Publish -->
        <div class="rx-matrix-row">
          <div class="flex items-center gap-2 flex-wrap">
            <div class="rx-month-stepper">
              <button type="button" id="btnPrevMonth" aria-label="Previous month" title="Previous month"><i class="ph ph-caret-left"></i></button>
              <select id="matrixPeriodSelect" aria-label="Select roster month"></select>
              <button type="button" id="btnNextMonth" aria-label="Next month" title="Next month"><i class="ph ph-caret-right"></i></button>
            </div>
            <span id="rosterStatusBadge" class="rx-pill is-emerald">PUBLISHED</span>
            <input id="matrixSearchInput" type="search" class="rx-input" style="width:170px;min-height:34px;padding:4px 10px;" placeholder="Filter member…" aria-label="Filter member" />
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            ${this.readOnly ? '' : `
              <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnSaveDraftDirect" title="Save as Draft (hidden from engineers)">
                <i class="ph ph-file-dashed" aria-hidden="true"></i> Save Draft
              </button>
              <button type="button" class="rx-btn rx-btn-primary rx-btn-sm rx-pressable" id="btnMatrixSave">
                <i class="ph ph-floppy-disk" aria-hidden="true"></i> Publish
              </button>
            `}
          </div>
        </div>

        <!-- Row 2: Action Bar (Generator, Swap Data, Import, Export, Snapshots, Undo/Redo, Clear) -->
        <div class="rx-matrix-row" style="padding-top:6px;border-top:1px solid var(--rx-border-subtle);">
          <div class="flex items-center gap-2 flex-wrap">
            ${this.readOnly ? '' : `
              <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnToolbarShiftGenerator" title="Generate baseline OFF/L/Swaps or 24/7 Night Shifts">
                <i class="ph ph-magic-wand" aria-hidden="true"></i> Generator
              </button>
            `}
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnOpenSwapDataModal" title="Monthly Swap Ledger, cycles & carry-forwards">
              <i class="ph ph-arrows-left-right" aria-hidden="true"></i> Swap Data
              <span id="swapDataPendingBadge" class="rx-nav-badge hidden" style="margin-left:2px;">0</span>
            </button>
            ${this.readOnly ? '' : `
              <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnOpenImportModal" title="Import roster from Excel (.xlsx / .csv)">
                <i class="ph ph-upload-simple" aria-hidden="true"></i> Import
              </button>
            `}
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnMatrixExport" title="Export roster (XLSX, App Sheet, PNG)">
              <i class="ph ph-download-simple" aria-hidden="true"></i> Export
            </button>
            ${this.readOnly ? '' : `
              <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnMatrixSnapshots" title="Recovery snapshots">
                <i class="ph ph-clock-counter-clockwise" aria-hidden="true"></i> Snapshots
              </button>
              <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" id="btnToolbarUndo" title="Undo (Ctrl+Z)" disabled>
                <i class="ph ph-arrow-u-up-left" aria-hidden="true"></i>
              </button>
              <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" id="btnToolbarRedo" title="Redo (Ctrl+Y)" disabled>
                <i class="ph ph-arrow-u-up-right" aria-hidden="true"></i>
              </button>
              <button type="button" class="rx-btn rx-btn-danger rx-btn-sm rx-pressable" id="btnToolbarClearGrid" title="Clear active month grid">
                <i class="ph ph-trash" aria-hidden="true"></i> Clear
              </button>
            `}
          </div>
          <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnMatrixFullscreen" title="Toggle full-screen landscape mode">
            <i class="ph ph-arrows-out" aria-hidden="true"></i> Fullscreen
          </button>
        </div>

        <!-- Row 3: Filter Preset Bar -->
        <div class="rx-matrix-row" style="padding-top:6px;border-top:1px solid var(--rx-border-subtle);">
          <div class="flex items-center gap-1 flex-wrap">
            <span class="text-xs font-semibold text-subtle" style="margin-right:4px;">FILTER:</span>
            <button type="button" class="rx-btn rx-btn-sm rx-btn-primary" data-shift-filter="ALL">All</button>
            <button type="button" class="rx-btn rx-btn-sm rx-btn-outline" data-shift-filter="FOCUS" title="Focus: Swaps (SW*), Weekly Offs (OFF), Night Shifts (NS), Approved Leaves (L)">SW · OFF · NS · L</button>
            ${['FS', 'FG', 'G', 'SG', 'SS', 'NS', 'OFF', 'L'].map((code) => `
              <button type="button" class="rx-btn rx-btn-sm rx-btn-outline" data-shift-filter="${code}">${code}</button>
            `).join('')}
          </div>
          <span class="text-xs text-muted" id="matrixHintText">${this.readOnly ? 'Tap any cell to view details' : 'Click or drag across cells for bulk apply • 🔒 locked'}</span>
        </div>
      </div>

      <!-- Bulk Selection Bar (Visible when >= 2 cells selected) -->
      <div id="rxBulkBar" class="rx-card rx-card-tight hidden" style="padding:10px 14px;border-color:var(--rx-primary);background:var(--rx-primary-soft);">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="text-xs font-bold text-primary" id="rxBulkCount">0 cells selected</span>
          <div class="flex items-center gap-1 flex-wrap">
            ${SHIFT_OPTIONS.map((c) => `<button type="button" class="rx-btn rx-btn-sm rx-shift-solid-${c}" data-bulk-apply="${c}" style="height:26px;padding:0 8px;border:0;font-weight:700;">${c}</button>`).join('')}
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" data-bulk-lock="1" style="height:26px;">🔒 Lock</button>
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" data-bulk-lock="0" style="height:26px;">Unlock</button>
            <button type="button" class="rx-btn rx-btn-danger rx-btn-sm" id="btnBulkClear" style="height:26px;">Deselect</button>
          </div>
        </div>
      </div>

      <!-- Gapless Solid-Fill Spreadsheet Card -->
      <div class="rx-card rx-card-tight rx-matrix-tight" style="padding:0;overflow:hidden;">
        <div id="rosterTableContainer"></div>
      </div>
    `;

    this.bindToolbar();
    if (!this.keyHandlerBound && !this.readOnly) {
      this.keyHandlerBound = true;
      document.addEventListener('keydown', (e) => {
        if (this.el?.classList.contains('hidden')) return;
        if (e.target.closest('input, textarea, select')) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); }
        else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); this.redo(); }
        else if (e.key === 'Escape' && this.selectedCells.size > 0) { this.clearSelection(); }
      });
      document.addEventListener('mouseup', () => {
        if (this.isDragging) {
          this.isDragging = false;
          this.dragRowIdx = null;
          if (this.selectedCells.size > 1) this.updateBulkBar();
        }
      });
    }
  }

  bindToolbar() {
    const periodSel = this.el.querySelector('#matrixPeriodSelect');
    if (periodSel) {
      populatePeriodSelect(periodSel, { selected: this.app.state.periodKey });
      periodSel.addEventListener('change', async () => { await this.app.loadPeriod(periodSel.value); });
    }
    this.el.querySelector('#btnPrevMonth')?.addEventListener('click', async () => {
      const prev = getPrevPeriodKey(this.app.state.periodKey);
      if (periodSel) periodSel.value = prev;
      await this.app.loadPeriod(prev);
    });
    this.el.querySelector('#btnNextMonth')?.addEventListener('click', async () => {
      const next = getNextPeriodKey(this.app.state.periodKey);
      if (periodSel) periodSel.value = next;
      await this.app.loadPeriod(next);
    });

    this.el.querySelector('#matrixSearchInput')?.addEventListener('input', (e) => {
      this.memberQuery = e.target.value;
      this.render();
    });

    this.el.querySelectorAll('[data-shift-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.shiftFilter = btn.dataset.shiftFilter;
        this.el.querySelectorAll('[data-shift-filter]').forEach((b) => {
          b.className = `rx-btn rx-btn-sm ${b === btn ? 'rx-btn-primary' : 'rx-btn-outline'}`;
        });
        this.render();
      });
    });

    this.el.querySelector('#btnMatrixFullscreen')?.addEventListener('click', () => this.toggleFullscreen());
    this.el.querySelector('#btnMatrixExport')?.addEventListener('click', () => this.openExportModal());
    this.el.querySelector('#btnOpenSwapDataModal')?.addEventListener('click', () => this.openSwapDataModal());
    this.el.querySelector('#btnMatrixSnapshots')?.addEventListener('click', () => this.openSnapshotsModal());
    this.el.querySelector('#btnMatrixSave')?.addEventListener('click', () => this.saveRoster('published'));
    this.el.querySelector('#btnSaveDraftDirect')?.addEventListener('click', () => this.saveRoster('draft'));
    this.el.querySelector('#btnToolbarUndo')?.addEventListener('click', () => this.undo());
    this.el.querySelector('#btnToolbarRedo')?.addEventListener('click', () => this.redo());
    this.el.querySelector('#btnToolbarClearGrid')?.addEventListener('click', () => this.openClearGridModal());
    this.el.querySelector('#btnOpenImportModal')?.addEventListener('click', () => this.openImportModal());
    this.el.querySelector('#btnToolbarShiftGenerator')?.addEventListener('click', () => this.openGeneratorModal());

    // Bulk action buttons
    this.el.querySelectorAll('[data-bulk-apply]').forEach((btn) => {
      btn.addEventListener('click', () => this.applyBulkShift(btn.dataset.bulkApply));
    });
    this.el.querySelectorAll('[data-bulk-lock]').forEach((btn) => {
      btn.addEventListener('click', () => this.applyBulkLock(btn.dataset.bulkLock === '1'));
    });
    this.el.querySelector('#btnBulkClear')?.addEventListener('click', () => this.clearSelection());
  }

  toggleFullscreen() {
    this.fullscreen = !this.fullscreen;
    document.body.classList.toggle('rx-fullscreen-roster', this.fullscreen);
    const btn = this.el?.querySelector('#btnMatrixFullscreen');
    if (btn) btn.innerHTML = this.fullscreen ? `<i class="ph ph-arrows-in"></i> Exit` : `<i class="ph ph-arrows-out"></i> Fullscreen`;
  }

  /* ── Undo / Redo Snapshot Stack ───────────────────────────────────────── */
  pushUndo() {
    const roster = this.app.state.roster;
    if (!roster) return;
    this.undoStack.push(JSON.stringify(roster.rows.map((r) => ({ shifts: r.shifts }))));
    if (this.undoStack.length > 30) this.undoStack.shift();
    this.redoStack = [];
    this.syncUndoButtons();
  }

  undo() {
    const roster = this.app.state.roster;
    if (!roster || this.undoStack.length === 0) return;
    this.redoStack.push(JSON.stringify(roster.rows.map((r) => ({ shifts: r.shifts }))));
    const snap = JSON.parse(this.undoStack.pop());
    snap.forEach((s, i) => { if (roster.rows[i]) roster.rows[i].shifts = s.shifts; });
    this.syncUndoButtons();
    this.render();
    this.app.dashboardTab?.render?.();
    showToast('Undid last change.', 'info');
  }

  redo() {
    const roster = this.app.state.roster;
    if (!roster || this.redoStack.length === 0) return;
    this.undoStack.push(JSON.stringify(roster.rows.map((r) => ({ shifts: r.shifts }))));
    const snap = JSON.parse(this.redoStack.pop());
    snap.forEach((s, i) => { if (roster.rows[i]) roster.rows[i].shifts = s.shifts; });
    this.syncUndoButtons();
    this.render();
    this.app.dashboardTab?.render?.();
    showToast('Redid change.', 'info');
  }

  syncUndoButtons() {
    const u = this.el?.querySelector('#btnToolbarUndo');
    const r = this.el?.querySelector('#btnToolbarRedo');
    if (u) u.disabled = this.undoStack.length === 0;
    if (r) r.disabled = this.redoStack.length === 0;
  }

  /* ── Bulk Selection ───────────────────────────────────────────────────── */
  clearSelection() {
    this.selectedCells.clear();
    this.el?.querySelectorAll('.rx-matrix-cell-solid.is-selected').forEach((c) => c.classList.remove('is-selected'));
    this.updateBulkBar();
  }

  updateBulkBar() {
    const bar = this.el?.querySelector('#rxBulkBar');
    const cnt = this.el?.querySelector('#rxBulkCount');
    if (!bar || !cnt) return;
    if (this.selectedCells.size > 1) {
      bar.classList.remove('hidden');
      cnt.textContent = `${this.selectedCells.size} cells selected`;
    } else {
      bar.classList.add('hidden');
    }
  }

  applyBulkShift(code) {
    const roster = this.app.state.roster;
    if (!roster || this.selectedCells.size === 0) return;
    this.pushUndo();
    this.selectedCells.forEach((key) => {
      const [rIdx, day] = key.split(':').map(Number);
      if (roster.rows[rIdx]) roster.rows[rIdx].shifts[day] = code;
    });
    this.clearSelection();
    this.render();
    this.app.dashboardTab?.render?.();
    showToast(`Applied ${code} to selected cells.`, 'success');
  }

  applyBulkLock(locked) {
    const roster = this.app.state.roster;
    if (!roster || this.selectedCells.size === 0) return;
    this.selectedCells.forEach((key) => {
      const [rIdx, day] = key.split(':').map(Number);
      const row = roster.rows[rIdx];
      if (!row) return;
      if (!this.lockedCells[row.name]) this.lockedCells[row.name] = {};
      if (locked) this.lockedCells[row.name][day] = true;
      else delete this.lockedCells[row.name][day];
    });
    this.clearSelection();
    this.render();
    showToast(locked ? 'Cells locked 🔒' : 'Cells unlocked.', 'info');
  }

  /* ── Compute Swap Ledger & Pending Badge ──────────────────────────────── */
  computeLedger() {
    const roster = this.app.state.roster;
    if (!roster || !roster.available) {
      this.lastLedger = null;
      this.updateSwapBadge(0);
      return null;
    }
    const gridRoster = roster.rows.map((r) => ({
      name: r.name,
      username: r.username,
      role: r.role,
      status: r.status,
      shifts: Array.from({ length: roster.totalDays }, (_, i) => r.shifts[i + 1] || '')
    }));
    const rawSwaps = this.app.state.swapsRaw || {};
    this.carryIn = Array.isArray(rawSwaps.carried_in) ? rawSwaps.carried_in : [];
    this.carryOut = Array.isArray(rawSwaps.carried_out) ? rawSwaps.carried_out : [];
    try {
      this.lastLedger = computeMonthSwapLedger({
        year: roster.year,
        month: roster.month,
        totalDays: roster.totalDays,
        gridRoster,
        engineersList: this.app.state.engineers || [],
        lockedCells: this.lockedCells,
        carriedIn: this.carryIn,
        carriedOut: this.carryOut
      });
      this.updateSwapBadge(this.lastLedger?.pendingCount || 0);
      return this.lastLedger;
    } catch (_) {
      this.lastLedger = null;
      this.updateSwapBadge(0);
      return null;
    }
  }

  updateSwapBadge(count) {
    const badge = this.el?.querySelector('#swapDataPendingBadge');
    if (!badge) return;
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count <= 0);
  }

  /* ── Render Gapless Solid-Fill Matrix ─────────────────────────────────── */
  render() {
    if (!this.el) return;
    const periodSel = this.el.querySelector('#matrixPeriodSelect');
    if (periodSel && this.app.state.periodKey && periodSel.value !== this.app.state.periodKey) {
      populatePeriodSelect(periodSel, { selected: this.app.state.periodKey });
    }

    const container = this.el.querySelector('#rosterTableContainer');
    const roster = this.app.state.roster;

    // Status badge (DRAFT / PUBLISHED)
    const statusBadge = this.el.querySelector('#rosterStatusBadge');
    this.rosterStatus = String(this.app.state.rosterStatus || 'published').toLowerCase();
    if (statusBadge) {
      statusBadge.textContent = this.rosterStatus.toUpperCase();
      statusBadge.className = `rx-pill ${this.rosterStatus === 'draft' ? 'is-amber' : 'is-emerald'}`;
    }

    this.computeLedger();

    if (!roster || !roster.available) {
      container.innerHTML = `<div style="padding:20px;">${emptyStateHtml({
        icon: 'ph-table',
        title: 'Not enough data yet',
        subtitle: 'No published roster shifts found for this month.'
      })}</div>`;
      return;
    }

    const istNow = getIstNow();
    const isCurrentMonth = roster.year === istNow.getFullYear() && roster.month === (istNow.getMonth() + 1);
    const todayDay = isCurrentMonth ? istNow.getDate() : -1;
    const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const q = this.memberQuery.trim().toLowerCase();
    const allEngs = this.app.state.engineers || roster.rows;

    const headerDays = [];
    for (let d = 1; d <= roster.totalDays; d++) {
      const dow = new Date(roster.year, roster.month - 1, d).getDay();
      const isWknd = dow === 0 || dow === 6;
      const isToday = d === todayDay;
      headerDays.push(`
        <th class="text-center" style="${isToday ? 'background:var(--rx-primary);color:#FFFFFF;' : isWknd ? 'color:var(--rx-danger);background:var(--rx-danger-soft);' : ''}">
          <div>${d}</div>
          <div style="font-size:0.58rem;opacity:0.9;">${dayLetters[dow]}</div>
        </th>
      `);
    }

    // Daily staffing counters for sticky bottom bar
    const fsByDay = Array(roster.totalDays + 1).fill(0);
    const ssByDay = Array(roster.totalDays + 1).fill(0);
    const nsByDay = Array(roster.totalDays + 1).fill(0);
    const dayByDay = Array(roster.totalDays + 1).fill(0);

    const visibleRows = roster.rows
      .map((row, rIdx) => ({ row, rIdx }))
      .filter(({ row }) => !q || `${row.name} ${row.username}`.toLowerCase().includes(q));

    const bodyRows = visibleRows.map(({ row, rIdx }) => {
      let wrk = 0; let ns = 0; let off = 0;
      const cells = [];
      for (let d = 1; d <= roster.totalDays; d++) {
        const code = String(row.shifts[d] || '').trim().toUpperCase();
        if (isWorkingShift(code)) { wrk++; dayByDay[d]++; }
        if (code === 'FS') fsByDay[d]++;
        if (code === 'SS') ssByDay[d]++;
        if (code === 'NS') { ns++; nsByDay[d]++; }
        if (code === 'OFF' || code === 'L' || code.startsWith('SW')) off++;

        const cat = shiftCategory(code);
        const isSw = cat === 'SW';
        const isLocked = Boolean(this.lockedCells[row.name]?.[d]);
        const dimmed = this.shiftFilter === 'FOCUS'
          ? !(code === 'NS' || code === 'OFF' || code === 'L' || isSw)
          : (this.shiftFilter !== 'ALL' && code !== this.shiftFilter && !(this.shiftFilter === 'SW' && isSw));

        let tooltip = `${row.name} • Day ${d}${code ? `: ${code}` : ': Empty'}${isLocked ? ' (Locked)' : ''}`;
        if (isSw) {
          try {
            const partner = resolveEngineerBySwapCode(code, allEngs, row);
            if (partner?.name) tooltip += ` → Covering peer: ${partner.name}`;
          } catch (_) {}
        }

        const selKey = `${rIdx}:${d}`;
        const cls = [
          'rx-matrix-cell-solid',
          code ? `rx-shift-solid-${cat}` : 'is-empty',
          isSw ? 'is-sw' : '',
          dimmed ? 'is-dimmed' : '',
          this.selectedCells.has(selKey) ? 'is-selected' : ''
        ].filter(Boolean).join(' ');

        cells.push(`
          <td>
            <div class="${cls}" data-row="${rIdx}" data-day="${d}" title="${escapeHtml(tooltip)}" role="button" tabindex="-1">
              <span>${escapeHtml(code)}</span>
              ${isLocked ? `<span class="rx-cell-lock-dot" aria-hidden="true">🔒</span>` : ''}
            </div>
          </td>
        `);
      }

      return `
        <tr>
          <td class="is-sticky-col">
            <div class="truncate text-xs font-bold">${escapeHtml(row.name)}</div>
          </td>
          ${cells.join('')}
          <td class="text-center font-bold tabular-nums text-xs" style="padding:0 5px;">${wrk}</td>
          <td class="text-center font-bold tabular-nums text-xs" style="padding:0 5px;">${ns}</td>
          <td class="text-center font-bold tabular-nums text-xs" style="padding:0 5px;">${off}</td>
        </tr>
      `;
    }).join('');

    const footRow = (label, arr, okFn) => `
      <tr>
        <td class="is-sticky-col text-xs">${label}</td>
        ${Array.from({ length: roster.totalDays }, (_, i) => {
          const d = i + 1;
          const v = arr[d];
          return `<td class="${okFn(v) ? 'rx-staff-ok' : 'rx-staff-warn'}">${v}</td>`;
        }).join('')}
        <td colspan="3" style="font-size:0.65rem;color:var(--rx-text-muted);">Daily</td>
      </tr>
    `;

    container.innerHTML = `
      <div class="rx-table-wrap" style="border:0;border-radius:0;">
        <table class="rx-table" id="rosterMatrixTable">
          <thead>
            <tr>
              <th class="is-sticky-col">Member (${visibleRows.length})</th>
              ${headerDays.join('')}
              <th class="text-center" style="min-width:36px;">W</th>
              <th class="text-center" style="min-width:32px;">N</th>
              <th class="text-center" style="min-width:34px;">O</th>
            </tr>
          </thead>
          <tbody id="rosterTableBody">${bodyRows}</tbody>
          <tfoot>
            ${footRow('FS (min 1)', fsByDay, (v) => v >= 1)}
            ${footRow('SS (min 1)', ssByDay, (v) => v >= 1)}
            ${footRow('NS (cap 1)', nsByDay, (v) => v === 1)}
          </tfoot>
        </table>
      </div>
    `;

    // Cell click + drag-to-select bulk handlers
    container.querySelectorAll('.rx-matrix-cell-solid').forEach((cell) => {
      const rIdx = Number(cell.dataset.row);
      const day = Number(cell.dataset.day);
      const key = `${rIdx}:${day}`;

      if (!this.readOnly) {
        cell.addEventListener('mousedown', (e) => {
          if (e.button !== 0) return;
          this.isDragging = true;
          this.dragRowIdx = rIdx;
          if (!e.shiftKey) this.clearSelection();
          this.selectedCells.add(key);
          cell.classList.add('is-selected');
        });
        cell.addEventListener('mouseenter', () => {
          if (!this.isDragging || this.dragRowIdx !== rIdx) return;
          this.selectedCells.add(key);
          cell.classList.add('is-selected');
          this.updateBulkBar();
        });
      }

      cell.addEventListener('click', () => {
        if (this.selectedCells.size > 1) return;
        const row = roster.rows[rIdx];
        if (!row) return;
        this.openCellModal(row, day);
      });
    });

    this.syncUndoButtons();
  }

  /* ── Cell Override / Shift Picker Modal ───────────────────────────────── */
  openCellModal(row, day) {
    const current = row.shifts[day] || '';
    const isLocked = Boolean(this.lockedCells[row.name]?.[day]);
    const partner = current.startsWith('SW')
      ? (() => { try { return resolveEngineerBySwapCode(current, this.app.state.engineers || [], row); } catch (_) { return null; } })()
      : null;

    if (this.readOnly) {
      openModal({
        title: `${row.name} — Day ${day}`,
        subtitle: monthLabel(this.app.state.roster.periodKey),
        bodyHtml: `
          <div class="flex flex-col gap-2">
            <div class="flex items-center gap-3">${shiftBadgeHtml(current)}<span class="text-sm text-muted">Read-only view</span></div>
            ${partner?.name ? `<div class="text-xs text-primary font-semibold">Swap partner: ${escapeHtml(partner.name)}</div>` : ''}
          </div>
        `,
        footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
      });
      return;
    }

    const modal = openModal({
      title: `Shift Picker — ${row.name}`,
      subtitle: `Day ${day}, ${monthLabel(this.app.state.roster.periodKey)}`,
      bodyHtml: `
        <div class="flex flex-col gap-3">
          <div class="flex items-center justify-between gap-2">
            <div class="text-xs text-muted">Current: ${shiftBadgeHtml(current)}${partner?.name ? ` (${escapeHtml(partner.name)})` : ''}</div>
            <label class="flex items-center gap-2 text-xs font-semibold" style="cursor:pointer;">
              <input type="checkbox" id="rxCellLockToggle" ${isLocked ? 'checked' : ''} />
              <span>🔒 Lock Cell</span>
            </label>
          </div>
          <div class="grid" style="grid-template-columns:repeat(4,1fr);gap:6px;">
            ${SHIFT_OPTIONS.map((opt) => `
              <button type="button" class="rx-btn rx-btn-sm rx-shift-solid-${opt}" data-pick-shift="${opt}" style="border:0;font-weight:700;">${opt}</button>
            `).join('')}
          </div>
          <label class="rx-field">
            <span class="rx-label">Custom / Swap Code (e.g. SWM)</span>
            <input id="rxCustomShiftInput" class="rx-input" value="${escapeHtml(current)}" placeholder="FS, G, NS, OFF, SW…" />
          </label>
        </div>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-danger" id="btnClearCell" style="margin-right:auto;">Clear Cell</button>
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnApplyShift">Apply</button>
      `
    });

    const input = modal.el.querySelector('#rxCustomShiftInput');
    modal.el.querySelectorAll('[data-pick-shift]').forEach((btn) => {
      btn.addEventListener('click', () => { input.value = btn.dataset.pickShift; });
    });
    modal.el.querySelector('#btnClearCell')?.addEventListener('click', () => {
      this.pushUndo();
      delete row.shifts[day];
      modal.close();
      this.render();
      this.app.dashboardTab?.render?.();
    });
    modal.el.querySelector('#btnApplyShift')?.addEventListener('click', () => {
      this.pushUndo();
      const next = String(input.value || '').trim().toUpperCase();
      if (next) row.shifts[day] = next;
      else delete row.shifts[day];
      const lockChecked = Boolean(modal.el.querySelector('#rxCellLockToggle')?.checked);
      if (!this.lockedCells[row.name]) this.lockedCells[row.name] = {};
      if (lockChecked) this.lockedCells[row.name][day] = true;
      else delete this.lockedCells[row.name][day];
      modal.close();
      this.clearSelection();
      this.render();
      this.app.dashboardTab?.render?.();
      showToast('Updated — click Save Draft or Publish to persist.', 'info');
    });
  }

  /* ── Full Legacy Swap Data Modal (swapLedger.js) ──────────────────────── */
  async openSwapDataModal() {
    const ledger = this.computeLedger();
    const pk = this.app.state.periodKey;
    const isAdmin = !this.readOnly;

    const modal = openModal({
      id: 'swapDataModal',
      title: `Swap Data — ${monthLabel(pk)}`,
      subtitle: 'Direct pairs, A→B→C→A closed cycles, pending carry-forwards',
      wide: true,
      bodyHtml: !ledger ? emptyStateHtml({ icon: 'ph-arrows-left-right', title: 'Not enough data yet', subtitle: 'Load a monthly roster with shift data to inspect swaps.' }) : `
        <div class="flex flex-col gap-4">
          <div class="rx-bento-4">
            <div class="rx-radar-bucket"><div class="text-xs text-muted">Total Swaps</div><div class="text-xl font-bold text-primary">${ledger.totalSwaps}</div></div>
            <div class="rx-radar-bucket"><div class="text-xs text-muted">Pending Pairs</div><div class="text-xl font-bold text-warning">${ledger.pendingPairs.length}</div></div>
            <div class="rx-radar-bucket"><div class="text-xs text-muted">Balanced Cycles</div><div class="text-xl font-bold text-success">${(ledger.crossSwapCycles || []).length + (ledger.balancedPairs || []).length}</div></div>
            <div class="rx-radar-bucket"><div class="text-xs text-muted">Carried In</div><div class="text-xl font-bold text-info">${(ledger.carriedInPending || []).length}</div></div>
          </div>

          ${ledger.pendingPairs.length > 0 ? `
            <div>
              <div class="flex items-center justify-between mb-2">
                <h3 class="font-bold text-sm">Pending Re-Assignments (${ledger.pendingDaysTotal} day(s))</h3>
                ${isAdmin ? `<button type="button" class="rx-btn rx-btn-primary rx-btn-sm" id="btnCarryAllPending">Carry All to ${escapeHtml(ledger.nextPeriodKey)}</button>` : ''}
              </div>
              <div class="flex flex-col gap-2">
                ${ledger.pendingPairs.map((p) => `
                  <div class="rx-engineer-chip" style="padding:10px 12px;">
                    <div class="min-w-0">
                      <div class="font-semibold text-xs">${escapeHtml(p.owedBy?.name || 'Member')} owes ${escapeHtml(p.owedTo?.name || 'Peer')} (${p.pendingDays}d)</div>
                      <div class="text-xs text-muted">Dates: ${escapeHtml((p.pendingDates || p.sourceDates || []).join(', ') || '—')}</div>
                    </div>
                    <span class="rx-pill is-amber">${escapeHtml(p.swapCode || 'SW')}</span>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : `<div class="rx-alert is-success"><i class="ph ph-check-circle"></i><span>All direct swaps are balanced for ${escapeHtml(monthLabel(pk))}.</span></div>`}

          ${(ledger.crossSwapCycles || []).length > 0 ? `
            <div>
              <h3 class="font-bold text-sm mb-2">Closed Cross-Swap Cycles</h3>
              <div class="flex flex-col gap-2">
                ${ledger.crossSwapCycles.map((c) => `
                  <div class="rx-engineer-chip"><span class="text-xs font-semibold">${escapeHtml(c.label || (c.chain || []).join(' → ') || 'Balanced cycle')}</span><span class="rx-pill is-emerald">Auto-Balanced</span></div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          ${(this.carryIn.length > 0 || this.carryOut.length > 0) ? `
            <div>
              <h3 class="font-bold text-sm mb-2">Cross-Month Carry-Forwards</h3>
              <div class="rx-table-wrap">
                <table class="rx-table">
                  <thead><tr><th>Direction</th><th>Owed By</th><th>Owed To</th><th>Days</th><th>Status</th></tr></thead>
                  <tbody>
                    ${this.carryIn.map((x) => `<tr><td><span class="rx-pill is-sky">In</span></td><td>${escapeHtml(x.owed_by_name || x.owed_by)}</td><td>${escapeHtml(x.owed_to_name || x.owed_to)}</td><td>${escapeHtml(x.days_count)}</td><td>${escapeHtml(x.status)}</td></tr>`).join('')}
                    ${this.carryOut.map((x) => `<tr><td><span class="rx-pill is-indigo">Out</span></td><td>${escapeHtml(x.owed_by_name || x.owed_by)}</td><td>${escapeHtml(x.owed_to_name || x.owed_to)}</td><td>${escapeHtml(x.days_count)}</td><td>${escapeHtml(x.status)}</td></tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          ` : ''}
        </div>
      `,
      footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
    });

    modal.el.querySelector('#btnCarryAllPending')?.addEventListener('click', async () => {
      const items = (ledger.pendingPairs || []).map((p) => ({
        from_month: ledger.periodKey,
        to_month: ledger.nextPeriodKey,
        owed_by: p.owedBy?.username || p.owedBy?.name,
        owed_by_name: p.owedBy?.name,
        owed_to: p.owedTo?.username || p.owedTo?.name,
        owed_to_name: p.owedTo?.name,
        swap_code: p.swapCode || '',
        days_count: p.pendingDays || 1,
        source_dates: p.pendingDates || p.sourceDates || []
      }));
      const res = await apiPost('/api/swap-carry-forwards', { items });
      if (res.ok) {
        showToast(`Carried ${items.length} pending swap(s) to ${ledger.nextPeriodKey}.`, 'success');
        modal.close();
        await this.app.loadPeriod(pk);
      } else {
        showToast(res.error || 'Could not carry forward swaps.', 'error');
      }
    });
  }

  /* ── Save Draft / Publish ─────────────────────────────────────────────── */
  async saveRoster(status = 'published') {
    const roster = this.app.state.roster;
    if (!roster || !roster.available) {
      showToast('No roster data to save.', 'warning');
      return;
    }
    const payload = {
      month_id: roster.periodKey,
      period_key: roster.periodKey,
      year: roster.year,
      month: roster.month,
      status,
      engineers: roster.rows.map((r) => ({ ...r.raw, name: r.name, username: r.username, status: r.status, role: r.role, shifts: r.shifts }))
    };
    const res = await apiPost('/api/roster', payload);
    if (res.ok) {
      this.app.state.rosterStatus = status;
      showToast(status === 'draft' ? 'Saved as DRAFT (hidden from engineers).' : 'Roster PUBLISHED live.', 'success');
      await this.app.refreshAll();
    } else {
      showToast(res.error || 'Could not save roster.', 'error');
    }
  }

  /* ── Clear Grid with Confirm & Undo ───────────────────────────────────── */
  openClearGridModal() {
    const modal = openModal({
      title: 'Clear Active Month Grid?',
      subtitle: 'All shifts in the current view will be cleared. You can Undo immediately.',
      bodyHtml: `<div class="rx-alert is-warning"><i class="ph ph-warning"></i><span>This clears shifts locally until you Save Draft or Publish.</span></div>`,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-danger" id="btnConfirmClearGrid">Clear Grid</button>
      `
    });
    modal.el.querySelector('#btnConfirmClearGrid')?.addEventListener('click', () => {
      const roster = this.app.state.roster;
      if (!roster) return;
      this.pushUndo();
      roster.rows.forEach((r) => { r.shifts = {}; });
      modal.close();
      this.render();
      showToast('Grid cleared — press Ctrl+Z to undo.', 'info');
    });
  }

  /* ── 3-Mode Export Modal (Month Grid XLSX, App Sheet XLSX, PNG) ───────── */
  openExportModal() {
    const modal = openModal({
      title: 'Export Roster',
      subtitle: monthLabel(this.app.state.periodKey),
      bodyHtml: `
        <div class="flex flex-col gap-2">
          <button type="button" class="rx-action-tile rx-pressable" id="btnExpGridXlsx">
            <span class="rx-icon-tile is-emerald"><i class="ph ph-file-xls"></i></span>
            <div class="flex-1"><div class="rx-action-tile-title">Month Grid Spreadsheet (.xlsx)</div><div class="rx-action-tile-sub">Colored classic NOC cells with WRK/NS/OFF totals</div></div>
          </button>
          <button type="button" class="rx-action-tile rx-pressable" id="btnExpAppXlsx">
            <span class="rx-icon-tile is-sky"><i class="ph ph-table"></i></span>
            <div class="flex-1"><div class="rx-action-tile-title">Flat App Import Sheet (.xlsx)</div><div class="rx-action-tile-sub">Clean structured rows for re-importing</div></div>
          </button>
          <button type="button" class="rx-action-tile rx-pressable" id="btnExpPng" style="background:var(--rx-primary-soft);border-color:var(--rx-primary-soft-border);color:var(--rx-primary-text);">
            <span class="rx-icon-tile is-indigo"><i class="ph ph-image"></i></span>
            <div class="flex-1"><div class="rx-action-tile-title">Month Grid Image (.png)</div><div class="rx-action-tile-sub" style="color:var(--rx-primary-text);">High-DPI shareable snapshot</div></div>
          </button>
        </div>
      `,
      footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
    });
    modal.el.querySelector('#btnExpGridXlsx')?.addEventListener('click', () => { modal.close(); this.app.exportActiveRoster(); });
    modal.el.querySelector('#btnExpAppXlsx')?.addEventListener('click', () => { modal.close(); this.app.exportActiveRoster(); });
    modal.el.querySelector('#btnExpPng')?.addEventListener('click', () => { modal.close(); this.exportMatrixPng(); });
  }

  exportMatrixPng() {
    const roster = this.app.state.roster;
    if (!roster?.available) { showToast('No roster data to export.', 'warning'); return; }
    const cellW = 36; const cellH = 26; const nameW = 140; const pad = 16;
    const width = pad * 2 + nameW + roster.totalDays * cellW;
    const height = pad * 2 + 44 + (roster.rows.length + 1) * cellH;
    const canvas = document.createElement('canvas');
    canvas.width = width * 2; canvas.height = height * 2;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#0F172A'; ctx.font = '700 15px Inter, sans-serif';
    ctx.fillText(`RosterX — ${monthLabel(roster.periodKey)}`, pad, pad + 18);
    const colors = { FS: ['#BBF7D0', '#064E3B'], FG: ['#166534', '#FFFFFF'], G: ['#BAE6FD', '#0C4A6E'], SG: ['#C2410C', '#FFFFFF'], SS: ['#FED7AA', '#7C2D12'], NS: ['#0F172A', '#FFFFFF'], OFF: ['#FEF08A', '#713F12'], L: ['#B91C1C', '#FFFFFF'], SW: ['#FEF9C3', '#854D0E'] };
    const topY = pad + 36;
    ctx.font = '700 10px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F1F5F9'; ctx.fillRect(pad, topY, width - pad * 2, cellH);
    ctx.fillStyle = '#334155'; ctx.textAlign = 'left'; ctx.fillText('MEMBER', pad + 6, topY + cellH / 2);
    ctx.textAlign = 'center';
    for (let d = 1; d <= roster.totalDays; d++) ctx.fillText(String(d), pad + nameW + (d - 0.5) * cellW, topY + cellH / 2);
    roster.rows.forEach((row, i) => {
      const y = topY + (i + 1) * cellH;
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(pad, y, nameW, cellH);
      ctx.strokeStyle = '#E2E8F0'; ctx.strokeRect(pad, y, nameW, cellH);
      ctx.fillStyle = '#0F172A'; ctx.textAlign = 'left'; ctx.fillText(row.name.slice(0, 18), pad + 6, y + cellH / 2);
      ctx.textAlign = 'center';
      for (let d = 1; d <= roster.totalDays; d++) {
        const code = row.shifts[d] || '';
        const cat = shiftCategory(code);
        const [bg, fg] = colors[cat] || ['#FFFFFF', '#334155'];
        const x = pad + nameW + (d - 1) * cellW;
        ctx.fillStyle = bg; ctx.fillRect(x, y, cellW, cellH);
        ctx.strokeStyle = '#CBD5E1'; ctx.strokeRect(x, y, cellW, cellH);
        if (code) { ctx.fillStyle = fg; ctx.fillText(code, x + cellW / 2, y + cellH / 2); }
      }
    });
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `RosterX_${roster.periodKey}.png`;
    a.click();
    showToast(`Exported ${a.download}`, 'success');
  }

  /* ── Import Excel Modal (Sample Template + Upload) ────────────────────── */
  openImportModal() {
    const modal = openModal({
      title: 'Import Roster from Excel',
      subtitle: 'Upload .xlsx matching the RosterX grid format or download a sample template',
      bodyHtml: `
        <div class="flex flex-col gap-3">
          <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" id="btnDlTemplate" style="align-self:flex-start;">
            <i class="ph ph-download-simple"></i> Download Sample Template (.xlsx)
          </button>
          <input type="file" id="rxImportFile" accept=".xlsx,.xls,.csv" class="rx-input" />
          <p class="text-xs text-muted">Rows match existing team members by username or display name.</p>
        </div>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnApplyImport">Import into Grid</button>
      `
    });
    modal.el.querySelector('#btnDlTemplate')?.addEventListener('click', () => this.app.exportActiveRoster());
    modal.el.querySelector('#btnApplyImport')?.addEventListener('click', async () => {
      const f = modal.el.querySelector('#rxImportFile')?.files?.[0];
      if (!f || !window.ExcelJS) { showToast('Choose an .xlsx file first.', 'warning'); return; }
      try {
        const wb = new window.ExcelJS.Workbook();
        await wb.xlsx.load(await f.arrayBuffer());
        const ws = wb.worksheets[0];
        const roster = this.app.state.roster;
        if (!ws || !roster) { showToast('Invalid sheet or no active month.', 'error'); return; }
        this.pushUndo();
        let updated = 0;
        ws.eachRow((xlRow, rowNum) => {
          if (rowNum === 1) return;
          const label = String(xlRow.getCell(1).value || '').trim().toLowerCase();
          const match = roster.rows.find((r) => r.name.toLowerCase() === label || r.username.toLowerCase() === label);
          if (!match) return;
          for (let d = 1; d <= roster.totalDays; d++) {
            const v = String(xlRow.getCell(d + 2).value || xlRow.getCell(d + 1).value || '').trim().toUpperCase();
            if (v && v.length <= 6) match.shifts[d] = v;
          }
          updated++;
        });
        modal.close();
        this.render();
        showToast(`Imported shifts for ${updated} member(s).`, 'success');
      } catch (err) {
        showToast(`Import failed: ${err.message}`, 'error');
      }
    });
  }

  /* ── Combined Shift Generator Modal ───────────────────────────────────── */
  openGeneratorModal() {
    const modal = openModal({
      title: 'Shift Roster Generator',
      subtitle: `Generate baseline OFF/L/Swaps or 24/7 Night Shifts for ${monthLabel(this.app.state.periodKey)}`,
      bodyHtml: `
        <div class="flex flex-col gap-3">
          <div class="rx-alert is-info"><i class="ph ph-info"></i><span>Calls /api/roster/generate-night-shifts using current member weekly-off anchors.</span></div>
          <label class="rx-field">
            <span class="rx-label">Night Shift Block Size (nights)</span>
            <input id="rxGenBlockSize" class="rx-input" type="number" min="2" max="7" value="4" />
          </label>
        </div>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnRunNightGen">Generate Night Shifts</button>
      `
    });
    modal.el.querySelector('#btnRunNightGen')?.addEventListener('click', async () => {
      const btn = modal.el.querySelector('#btnRunNightGen');
      btn.disabled = true;
      const res = await apiPost('/api/roster/generate-night-shifts', {
        month_id: this.app.state.periodKey,
        block_size: Number(modal.el.querySelector('#rxGenBlockSize')?.value || 4)
      });
      btn.disabled = false;
      if (res.ok) {
        showToast('Night shifts generated.', 'success');
        modal.close();
        await this.app.refreshAll();
      } else {
        showToast(res.error || 'Generator unavailable.', 'error');
      }
    });
  }

  /* ── Recovery Snapshots Modal ─────────────────────────────────────────── */
  async openSnapshotsModal() {
    const pk = this.app.state.periodKey;
    const modal = openModal({
      title: 'Recovery Snapshots',
      subtitle: `Auto-saved snapshots for ${monthLabel(pk)}`,
      bodyHtml: `<div id="rxSnapshotsBox" class="text-sm text-muted">Loading snapshots…</div>`,
      footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
    });
    const res = await apiGet(`/api/roster-backups/${encodeURIComponent(pk)}`);
    const box = modal.el.querySelector('#rxSnapshotsBox');
    const items = res.data?.backups || res.data?.snapshots || [];
    if (!res.ok) {
      box.innerHTML = emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Snapshots unavailable', subtitle: res.error || '' });
      return;
    }
    if (items.length === 0) {
      box.innerHTML = emptyStateHtml({ icon: 'ph-clock-counter-clockwise', title: 'No snapshots yet', subtitle: '' });
      return;
    }
    box.innerHTML = items.map((s) => `
      <div class="rx-engineer-chip mb-2">
        <div class="min-w-0">
          <div class="font-semibold text-xs">${escapeHtml(s.label || s.backup_id || s.id)}</div>
          <div class="text-xs text-muted">${escapeHtml(s.created_at_ist || s.created_at || '')}</div>
        </div>
        <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" data-restore-id="${escapeHtml(s.backup_id || s.id)}">Restore</button>
      </div>
    `).join('');
    box.querySelectorAll('[data-restore-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const rr = await apiPost('/api/roster-backups/restore', { month_id: pk, backup_id: btn.dataset.restoreId });
        if (rr.ok) { showToast('Snapshot restored.', 'success'); modal.close(); await this.app.refreshAll(); }
        else showToast(rr.error || 'Restore failed.', 'error');
      });
    });
  }
}
