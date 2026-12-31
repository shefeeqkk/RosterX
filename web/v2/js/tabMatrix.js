/**
 * RosterX Web UI v2 — 31-Day Roster Matrix Tab
 * Sticky engineer column, weekend & today highlights, shift filter chips,
 * cell override modal (admin only), full-screen landscape toggle, Export XLSX,
 * Recovery Snapshots modal, and AI Generate / Constraints trigger.
 */

import { apiGet, apiPost } from './api.js';
import { getIstNow, monthLabel, populatePeriodSelect } from './dateUtils.js';
import { emptyStateHtml, escapeHtml, isWorkingShift, openModal, shiftBadgeHtml, showToast } from './ui.js';

const SHIFT_OPTIONS = ['FS', 'FG', 'G', 'SG', 'SS', 'NS', 'OFF', 'L'];

export class MatrixTab {
  constructor(app, { readOnly = false } = {}) {
    this.app = app;
    this.readOnly = readOnly;
    this.el = null;
    this.shiftFilter = 'ALL';
    this.fullscreen = false;
  }

  mount(container) {
    this.el = container;
    this.el.innerHTML = `
      <div class="rx-card rx-matrix-chrome">
        <div class="rx-card-header" style="margin-bottom:10px;">
          <div>
            <h2 class="rx-card-title">Monthly Roster Matrix</h2>
            <p class="rx-card-subtitle" id="matrixSubtitle">Sticky 31-day shift grid (IST)</p>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <select id="matrixPeriodSelect" class="rx-select" style="width:auto;min-width:165px;min-height:34px;padding:4px 10px;" aria-label="Select roster month"></select>
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnMatrixFullscreen" title="Toggle full-screen landscape view">
              <i class="ph ph-arrows-out" aria-hidden="true"></i> Fullscreen
            </button>
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnMatrixExport">
              <i class="ph ph-file-xls" aria-hidden="true"></i> Export
            </button>
            ${this.readOnly ? '' : `
              <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnMatrixSnapshots">
                <i class="ph ph-clock-counter-clockwise" aria-hidden="true"></i> Snapshots
              </button>
              <button type="button" class="rx-btn rx-btn-primary rx-btn-sm rx-pressable" id="btnMatrixSave">
                <i class="ph ph-floppy-disk" aria-hidden="true"></i> Save &amp; Publish
              </button>
            `}
          </div>
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          ${['ALL', 'FS', 'FG', 'G', 'SG', 'SS', 'NS', 'OFF', 'L'].map((code) => `
            <button type="button" class="rx-btn rx-btn-sm ${this.shiftFilter === code ? 'rx-btn-primary' : 'rx-btn-outline'}" data-shift-filter="${code}">
              ${code === 'ALL' ? 'All Shifts' : code}
            </button>
          `).join('')}
        </div>
      </div>

      <div class="rx-card rx-card-tight" style="padding:10px;">
        <div class="flex items-center justify-between gap-2 mb-2">
          <span class="text-xs text-muted" id="matrixLegendNote">Tap any cell${this.readOnly ? ' to inspect shift details' : ' to override shift'}</span>
          ${this.fullscreen ? '' : `<button type="button" class="rx-btn rx-btn-outline rx-btn-sm hidden" id="btnExitMatrixFs">Exit Fullscreen</button>`}
        </div>
        <div id="rosterTableContainer"></div>
      </div>
    `;

    const periodSel = this.el.querySelector('#matrixPeriodSelect');
    if (periodSel) {
      populatePeriodSelect(periodSel, { selected: this.app.state.periodKey });
      periodSel.addEventListener('change', async () => {
        await this.app.loadPeriod(periodSel.value);
      });
    }

    this.el.querySelectorAll('[data-shift-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.shiftFilter = btn.dataset.shiftFilter;
        this.el.querySelectorAll('[data-shift-filter]').forEach((b) => {
          const active = b === btn;
          b.className = `rx-btn rx-btn-sm ${active ? 'rx-btn-primary' : 'rx-btn-outline'}`;
        });
        this.render();
      });
    });

    this.el.querySelector('#btnMatrixFullscreen')?.addEventListener('click', () => this.toggleFullscreen());
    this.el.querySelector('#btnMatrixExport')?.addEventListener('click', () => this.app.exportActiveRoster());
    this.el.querySelector('#btnMatrixSnapshots')?.addEventListener('click', () => this.openSnapshotsModal());
    this.el.querySelector('#btnMatrixSave')?.addEventListener('click', () => this.saveRoster());
  }

  toggleFullscreen() {
    this.fullscreen = !this.fullscreen;
    document.body.classList.toggle('rx-fullscreen-roster', this.fullscreen);
    const btn = this.el?.querySelector('#btnMatrixFullscreen');
    if (btn) btn.innerHTML = this.fullscreen ? `<i class="ph ph-arrows-in"></i> Exit` : `<i class="ph ph-arrows-out"></i> Fullscreen`;
  }

  render() {
    if (!this.el) return;
    const container = this.el.querySelector('#rosterTableContainer');
    const roster = this.app.state.roster;
    const sub = this.el.querySelector('#matrixSubtitle');
    if (sub) sub.textContent = roster?.periodKey ? `${monthLabel(roster.periodKey)} • ${roster.rows.length} members` : 'Unavailable';

    if (!roster || !roster.available) {
      container.innerHTML = emptyStateHtml({
        icon: 'ph-table',
        title: 'Not enough data yet',
        subtitle: 'No published roster shifts found for this month.'
      });
      return;
    }

    const istNow = getIstNow();
    const isCurrentMonth = roster.year === istNow.getFullYear() && roster.month === (istNow.getMonth() + 1);
    const todayDay = isCurrentMonth ? istNow.getDate() : -1;
    const dayLetters = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

    const headerDays = [];
    for (let d = 1; d <= roster.totalDays; d++) {
      const dow = new Date(roster.year, roster.month - 1, d).getDay();
      const isWknd = dow === 0 || dow === 6;
      const isToday = d === todayDay;
      headerDays.push(`
        <th class="text-center" style="min-width:44px;${isToday ? 'background:var(--rx-primary-soft);color:var(--rx-primary-text);' : isWknd ? 'color:var(--rx-warning);' : ''}">
          <div>${d}</div>
          <div style="font-size:0.62rem;opacity:0.85;">${dayLetters[dow]}</div>
        </th>
      `);
    }

    const bodyRows = roster.rows.map((row, rIdx) => {
      let wrk = 0;
      let ns = 0;
      let off = 0;
      const cells = [];
      for (let d = 1; d <= roster.totalDays; d++) {
        const code = row.shifts[d] || '';
        if (isWorkingShift(code)) wrk++;
        if (code === 'NS') ns++;
        if (code === 'OFF' || code === 'L' || code.startsWith('SW')) off++;

        const dow = new Date(roster.year, roster.month - 1, d).getDay();
        const isWknd = dow === 0 || dow === 6;
        const isToday = d === todayDay;
        const dimmed = this.shiftFilter !== 'ALL' && code !== this.shiftFilter && !(this.shiftFilter === 'SW' && code.startsWith('SW'));

        cells.push(`
          <td class="rx-matrix-cell ${isToday ? 'is-today' : isWknd ? 'is-weekend' : ''}" data-row="${rIdx}" data-day="${d}" style="${dimmed ? 'opacity:0.25;' : ''}">
            ${shiftBadgeHtml(code)}
          </td>
        `);
      }

      return `
        <tr>
          <td class="is-sticky-col">
            <div class="truncate">${escapeHtml(row.name)}</div>
            <div class="text-xs text-subtle font-normal">${escapeHtml(row.status)}</div>
          </td>
          ${cells.join('')}
          <td class="text-center font-semibold tabular-nums">${wrk}</td>
          <td class="text-center font-semibold tabular-nums">${ns}</td>
          <td class="text-center font-semibold tabular-nums">${off}</td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <div class="rx-table-wrap">
        <table class="rx-table" id="rosterMatrixTable">
          <thead>
            <tr>
              <th class="is-sticky-col">Member</th>
              ${headerDays.join('')}
              <th class="text-center">WRK</th>
              <th class="text-center">NS</th>
              <th class="text-center">OFF</th>
            </tr>
          </thead>
          <tbody id="rosterTableBody">${bodyRows}</tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.rx-matrix-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        const row = roster.rows[Number(cell.dataset.row)];
        const day = Number(cell.dataset.day);
        if (!row) return;
        this.openCellModal(row, day);
      });
    });
  }

  openCellModal(row, day) {
    const current = row.shifts[day] || '';
    if (this.readOnly) {
      openModal({
        title: `${row.name} — Day ${day}`,
        subtitle: monthLabel(this.app.state.roster.periodKey),
        bodyHtml: `<div class="flex items-center gap-3">${shiftBadgeHtml(current)}<span class="text-sm text-muted">Read-only view</span></div>`,
        footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
      });
      return;
    }

    const modal = openModal({
      title: `Override Shift — ${row.name}`,
      subtitle: `Day ${day}, ${monthLabel(this.app.state.roster.periodKey)}`,
      bodyHtml: `
        <div class="flex flex-col gap-3">
          <div class="text-xs text-muted">Current: ${shiftBadgeHtml(current)}</div>
          <div class="flex flex-wrap gap-2">
            ${SHIFT_OPTIONS.map((opt) => `
              <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" data-pick-shift="${opt}">${shiftBadgeHtml(opt)}</button>
            `).join('')}
          </div>
          <label class="rx-field">
            <span class="rx-label">Or custom swap code (e.g. SWM)</span>
            <input id="rxCustomShiftInput" class="rx-input" value="${escapeHtml(current)}" placeholder="FS, G, NS, OFF, SW…" />
          </label>
        </div>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnApplyShift">Apply Change</button>
      `
    });

    const input = modal.el.querySelector('#rxCustomShiftInput');
    modal.el.querySelectorAll('[data-pick-shift]').forEach((btn) => {
      btn.addEventListener('click', () => { input.value = btn.dataset.pickShift; });
    });
    modal.el.querySelector('#btnApplyShift')?.addEventListener('click', () => {
      const next = String(input.value || '').trim().toUpperCase();
      if (next) row.shifts[day] = next;
      else delete row.shifts[day];
      modal.close();
      this.render();
      this.app.dashboardTab?.render();
      showToast('Shift updated locally — click Save & Publish to persist.', 'info');
    });
  }

  async saveRoster() {
    const roster = this.app.state.roster;
    if (!roster || !roster.available) {
      showToast('No roster data to save.', 'warning');
      return;
    }
    const payload = {
      month_id: roster.periodKey,
      period_key: roster.periodKey,
      roster: roster.rows.map((r) => ({ ...r.raw, name: r.name, username: r.username, shifts: r.shifts }))
    };
    const res = await apiPost('/api/roster', payload);
    if (res.ok) {
      showToast('Roster saved & published.', 'success');
      await this.app.refreshAll();
    } else {
      showToast(res.error || 'Could not save roster.', 'error');
    }
  }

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
      box.innerHTML = emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Snapshots unavailable', subtitle: res.error || 'Could not reach backups API.' });
      return;
    }
    if (items.length === 0) {
      box.innerHTML = emptyStateHtml({ icon: 'ph-clock-counter-clockwise', title: 'No snapshots yet', subtitle: 'Snapshots are saved automatically when publishing rosters.' });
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
        if (rr.ok) {
          showToast('Snapshot restored.', 'success');
          modal.close();
          await this.app.refreshAll();
        } else {
          showToast(rr.error || 'Restore failed.', 'error');
        }
      });
    });
  }
}
