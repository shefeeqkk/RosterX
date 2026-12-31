/**
 * RosterX Web UI v2 — Full-Parity More Hub & Diagnostics Tab
 *
 * Directly mounts proven legacy controllers (styled via legacy-bridge.css, zero Tailwind CDN):
 * - LeaveApprovalsController (Admin) / LeaveController (Engineer & Manager)
 * - CredentialTrackerController (Full CRUD, test-check, audit logs)
 * - MyTeamViewController (Full team directory with search)
 * - Read-Only Swaps Carry-Forward Ledger (Admin)
 * - Diagnostics, Constraints, Gemini AI Settings & Live Server Logs (Admin)
 */

import { apiGet, apiPost } from './api.js';
import { LeaveApprovalsController, LeaveController } from './leaveController.js';
import { CredentialTrackerController } from './credentialTracker.js';
import { MyTeamViewController } from './myTeamView.js';
import {
  emptyStateHtml,
  escapeHtml,
  isSwipeEnabled,
  openModal,
  setSwipeEnabled,
  showToast
} from './ui.js';

export class MoreHubTab {
  constructor(app, { isAdmin = true } = {}) {
    this.app = app;
    this.isAdmin = isAdmin;
    this.el = null;
    this.section = isAdmin ? 'diagnostics' : 'leaves';
    this.leaveCtrl = null;
    this.credCtrl = null;
    this.teamCtrl = null;
  }

  mount(container) {
    this.el = container;
    this.renderShell();
  }

  setSection(sec) {
    this.section = sec;
    this.renderShell();
    this.render();
  }

  renderShell() {
    if (!this.el) return;
    const pending = this.app.getPendingLeaveCount();
    const sections = [
      ...(this.isAdmin ? [{ id: 'diagnostics', label: 'Diagnostics', icon: 'ph-pulse' }] : []),
      { id: 'leaves', label: 'Leave Requests', icon: 'ph-calendar-check', badge: pending },
      { id: 'swaps', label: 'Swaps Ledger', icon: 'ph-arrows-left-right' },
      { id: 'credentials', label: 'Credential Tracker', icon: 'ph-key' },
      { id: 'myteam', label: 'My Team', icon: 'ph-users-three' },
      { id: 'settings', label: 'Preferences', icon: 'ph-sliders-horizontal' }
    ];

    this.el.innerHTML = `
      <div class="flex items-center gap-2 flex-wrap">
        ${sections.map((s) => `
          <button type="button" class="rx-btn rx-btn-sm ${this.section === s.id ? 'rx-btn-primary' : 'rx-btn-outline'} rx-pressable" data-more-sec="${s.id}">
            <i class="ph ${s.icon}" aria-hidden="true"></i>
            <span>${escapeHtml(s.label)}</span>
            ${s.badge > 0 ? `<span class="rx-nav-badge" style="margin-left:2px;">${s.badge}</span>` : ''}
          </button>
        `).join('')}
      </div>
      <div id="rxMoreBody" class="rx-legacy-wrap"></div>
    `;

    this.el.querySelectorAll('[data-more-sec]').forEach((btn) => {
      btn.addEventListener('click', () => this.setSection(btn.dataset.moreSec));
    });
  }

  render() {
    const body = this.el?.querySelector('#rxMoreBody');
    if (!body) return;
    if (this.section === 'diagnostics' && this.isAdmin) this.renderDiagnostics(body);
    else if (this.section === 'leaves') this.renderLeaves(body);
    else if (this.section === 'swaps') this.renderSwapsReadOnly(body);
    else if (this.section === 'credentials') this.renderCredentials(body);
    else if (this.section === 'myteam') this.renderMyTeam(body);
    else this.renderSettings(body);
  }

  async renderDiagnostics(body) {
    const info = this.app.state.serverInfo;
    const srv = this.app.state.telemetryServer;
    const usr = this.app.state.telemetryUsers;

    body.innerHTML = `
      <div class="rx-bento-4 mb-4">
        <div class="rx-card rx-card-tight">
          <div class="rx-kpi-label">Host Uptime</div>
          <div class="rx-kpi-value is-indigo mt-1" id="telemetryUptime">${escapeHtml(info?.uptime_formatted || '—')}</div>
        </div>
        <div class="rx-card rx-card-tight">
          <div class="rx-kpi-label">Atlas Ping Latency</div>
          <div class="rx-kpi-value is-emerald mt-1" id="telemetryPing">${info?.latency_ms ? `${info.latency_ms} ms` : '—'}</div>
        </div>
        <div class="rx-card rx-card-tight">
          <div class="rx-kpi-label">Total Users</div>
          <div class="rx-kpi-value is-sky mt-1" id="telemetryTotalUsers">${usr?.total_engineers ?? usr?.total_users ?? '—'}</div>
        </div>
        <div class="rx-card rx-card-tight">
          <div class="rx-kpi-label">Active (24h) / RSS</div>
          <div class="rx-kpi-value is-amber mt-1" id="telemetryMemory">${usr?.active_windows?.last_24h ?? usr?.active_24h ?? '—'} / ${(srv?.memory_rss_mb ?? srv?.memory_mb) ? `${Math.round(srv.memory_rss_mb ?? srv.memory_mb)} MB` : '—'}</div>
        </div>
      </div>

      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">Live Server Logs &amp; Settings</h2>
            <p class="rx-card-subtitle">Fetched on demand from /api/server-logs</p>
          </div>
          <div class="flex gap-2 flex-wrap">
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" id="btnOpenAiKeys">
              <i class="ph ph-key" aria-hidden="true"></i> Gemini AI Keys
            </button>
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" id="btnOpenConstraints">
              <i class="ph ph-sliders" aria-hidden="true"></i> Constraints
            </button>
            <button type="button" class="rx-btn rx-btn-primary rx-btn-sm" id="btnRefreshLogs">
              <i class="ph ph-arrows-clockwise" aria-hidden="true"></i> Fetch Logs
            </button>
          </div>
        </div>
        <pre id="rxServerLogsPre" class="rx-terminal">Click "Fetch Logs" to retrieve recent backend logs.</pre>
      </div>
    `;

    body.querySelector('#btnRefreshLogs')?.addEventListener('click', async () => {
      const pre = body.querySelector('#rxServerLogsPre');
      pre.textContent = 'Fetching logs…';
      const res = await apiGet('/api/server-logs');
      if (res.ok) {
        const lines = res.data?.logs || res.data?.lines || res.data;
        pre.textContent = Array.isArray(lines) ? lines.join('\n') : (typeof lines === 'string' ? lines : JSON.stringify(lines, null, 2));
      } else {
        pre.textContent = `Unavailable: ${res.error}`;
      }
    });
    body.querySelector('#btnOpenConstraints')?.addEventListener('click', () => this.openConstraintsModal());
    body.querySelector('#btnOpenAiKeys')?.addEventListener('click', () => this.openAiSettingsModal());
  }

  async openConstraintsModal() {
    const res = await apiGet('/api/constraints');
    const c = res.data?.constraints || res.data || {};
    const modal = openModal({
      title: 'Operational Constraints',
      subtitle: 'Policy rules synced with /api/constraints',
      bodyHtml: `
        <form id="rxConstraintsForm" class="flex flex-col gap-3">
          <div class="rx-bento-even" style="gap:12px;">
            <label class="rx-field"><span class="rx-label">Night Shift Cap</span><input class="rx-input" type="number" name="max_night_shifts" value="${escapeHtml(c.max_night_shifts ?? c.nightHeadcount ?? 1)}" /></label>
            <label class="rx-field"><span class="rx-label">Min FS Daily</span><input class="rx-input" type="number" name="min_fs" value="${escapeHtml(c.min_fs ?? c.fsMin ?? 1)}" /></label>
          </div>
          <div class="rx-bento-even" style="gap:12px;">
            <label class="rx-field"><span class="rx-label">Min SS Daily</span><input class="rx-input" type="number" name="min_ss" value="${escapeHtml(c.min_ss ?? c.ssMin ?? 1)}" /></label>
            <label class="rx-field"><span class="rx-label">Max Consecutive Days</span><input class="rx-input" type="number" name="max_consecutive_days" value="${escapeHtml(c.max_consecutive_days ?? c.maxConsecutiveDays ?? 6)}" /></label>
          </div>
          <label class="rx-field">
            <span class="rx-label">Post-Night Rest Days</span>
            <input class="rx-input" type="number" name="post_night_rest_days" value="${escapeHtml(c.post_night_rest_days ?? c.postNightRestDays ?? 2)}" />
          </label>
          <label class="rx-field">
            <span class="rx-label">Custom Directives</span>
            <textarea class="rx-textarea" name="custom_directives" rows="3">${escapeHtml(c.custom_directives || c.customDirectives || '')}</textarea>
          </label>
        </form>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnSaveConstraints">Save Constraints</button>
      `
    });
    modal.el.querySelector('#btnSaveConstraints')?.addEventListener('click', async () => {
      const fd = new FormData(modal.el.querySelector('#rxConstraintsForm'));
      const payload = {
        ...c,
        max_night_shifts: Number(fd.get('max_night_shifts')),
        min_fs: Number(fd.get('min_fs')),
        min_ss: Number(fd.get('min_ss')),
        max_consecutive_days: Number(fd.get('max_consecutive_days')),
        post_night_rest_days: Number(fd.get('post_night_rest_days')),
        custom_directives: String(fd.get('custom_directives') || '').trim()
      };
      const save = await apiPost('/api/constraints', payload);
      if (save.ok) { showToast('Constraints saved.', 'success'); modal.close(); }
      else showToast(save.error || 'Could not save constraints.', 'error');
    });
  }

  async openAiSettingsModal() {
    const res = await apiGet('/api/admin/ai-settings');
    const keys = res.data?.keys || [];
    const model = res.data?.selected_model || 'gemini-2.5-flash';
    const modal = openModal({
      title: 'Gemini AI Settings',
      subtitle: 'Manage masked API keys and model selection (/api/admin/ai-settings)',
      bodyHtml: `
        <div class="flex flex-col gap-3">
          <label class="rx-field">
            <span class="rx-label">Selected Model</span>
            <select id="rxAiModelSel" class="rx-select">
              ${['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-3.8-flash'].map((m) => `<option value="${m}" ${m === model ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
          </label>
          <div class="flex flex-col gap-2">
            <span class="rx-label">Configured Keys (${keys.length})</span>
            ${keys.length === 0 ? `<div class="text-xs text-muted">No keys configured yet.</div>` : keys.map((k) => `
              <div class="rx-engineer-chip"><span class="font-mono text-xs">${escapeHtml(k.masked || '****')}</span><span class="rx-pill is-neutral">Len ${escapeHtml(k.length ?? '—')}</span></div>
            `).join('')}
          </div>
          <label class="rx-field">
            <span class="rx-label">Add New API Key</span>
            <input id="rxNewAiKey" type="password" class="rx-input" placeholder="Paste Gemini API key…" autocomplete="off" />
          </label>
        </div>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnSaveAiKey">Save Settings</button>
      `
    });
    modal.el.querySelector('#btnSaveAiKey')?.addEventListener('click', async () => {
      const addKey = modal.el.querySelector('#rxNewAiKey').value.trim();
      const selectedModel = modal.el.querySelector('#rxAiModelSel').value;
      const body = { selected_model: selectedModel };
      if (addKey) body.add_key = addKey;
      const save = await apiPost('/api/admin/ai-settings', body);
      if (save.ok) { showToast('AI settings saved.', 'success'); modal.close(); }
      else showToast(save.error || 'Could not update AI settings.', 'error');
    });
  }

  /* ── Full Legacy Leave Controller (Admin + Engineer/Manager) ──────────── */
  renderLeaves(body) {
    body.innerHTML = `<div id="rxLegacyLeaveMount" class="rx-card rx-card-tight"></div>`;
    const mountEl = body.querySelector('#rxLegacyLeaveMount');
    try {
      if (this.isAdmin) {
        this.leaveCtrl = new LeaveApprovalsController({
          container: mountEl,
          currentUser: this.app.user,
          onToast: (m, t) => showToast(m, t || 'info'),
          onBack: () => this.app.switchTab('dashboard'),
          onRosterMutated: async () => { await this.app.refreshAll(); }
        });
        if (typeof this.leaveCtrl.mount === 'function') this.leaveCtrl.mount();
        else if (typeof this.leaveCtrl.render === 'function') this.leaveCtrl.render();
        if (typeof this.leaveCtrl.load === 'function') this.leaveCtrl.load();
      } else {
        this.leaveCtrl = new LeaveController({
          container: mountEl,
          currentUser: this.app.user,
          isManager: Boolean(this.app.isManager),
          onBack: () => this.app.switchTab('dashboard'),
          onToast: (m, t) => showToast(m, t || 'info'),
          onRefreshRoster: async () => { await this.app.refreshAll(); }
        });
        if (typeof this.leaveCtrl.mount === 'function') this.leaveCtrl.mount();
        else if (typeof this.leaveCtrl.render === 'function') this.leaveCtrl.render();
        if (typeof this.leaveCtrl.load === 'function') this.leaveCtrl.load();
      }
    } catch (err) {
      mountEl.innerHTML = emptyStateHtml({ icon: 'ph-warning', title: 'Leave controller unavailable', subtitle: err.message });
    }
  }

  /* ── Read-Only Swaps Carry-Forward Ledger ─────────────────────────────── */
  async renderSwapsReadOnly(body) {
    body.innerHTML = `<div class="rx-card"><div class="text-sm text-muted">Loading read-only swaps ledger…</div></div>`;
    const res = await apiGet(`/api/swap-carry-forwards/${encodeURIComponent(this.app.state.periodKey)}`);
    const ci = Array.isArray(res.data?.carried_in) ? res.data.carried_in.map((x) => ({ ...x, _dir: 'Carried In' })) : [];
    const co = Array.isArray(res.data?.carried_out) ? res.data.carried_out.map((x) => ({ ...x, _dir: 'Carried Out' })) : [];
    const items = [...ci, ...co];
    body.innerHTML = `
      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">Swaps Ledger</h2>
            <p class="rx-card-subtitle">Carry-forwards for ${escapeHtml(this.app.state.periodKey)} (use Roster Matrix → Swap Data for full cycles)</p>
          </div>
          <span class="rx-pill is-neutral">Read-Only</span>
        </div>
        ${res.status === 403 ? emptyStateHtml({ icon: 'ph-lock', title: 'Admin-only view', subtitle: 'The cross-month carry-forward ledger is restricted to administrators.' })
          : !res.ok ? emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Ledger unavailable', subtitle: res.error || '' })
          : items.length === 0 ? emptyStateHtml({ icon: 'ph-arrows-left-right', title: 'No carry-forward swaps yet', subtitle: '' })
          : `<div class="rx-table-wrap"><table class="rx-table"><thead><tr><th>Direction</th><th>Source Dates</th><th>Owed By</th><th>Owed To</th><th>Days</th><th>Status</th></tr></thead><tbody>
              ${items.map((s) => `<tr>
                <td><span class="rx-pill is-indigo">${escapeHtml(s._dir)}</span></td>
                <td>${escapeHtml(Array.isArray(s.source_dates) ? s.source_dates.join(', ') : '—')}</td>
                <td>${escapeHtml(s.owed_by_name || s.owed_by || '—')}</td>
                <td>${escapeHtml(s.owed_to_name || s.owed_to || '—')}</td>
                <td>${escapeHtml(s.days_count ?? 1)}</td>
                <td><span class="rx-pill is-neutral">${escapeHtml(s.status || 'pending')}</span></td>
              </tr>`).join('')}
            </tbody></table></div>`}
      </div>
    `;
  }

  /* ── Full Legacy Credential Tracker (CRUD, Test Check, Audit Logs) ────── */
  renderCredentials(body) {
    body.innerHTML = `<div id="rxLegacyCredMount" class="rx-card rx-card-tight"></div>`;
    const mountEl = body.querySelector('#rxLegacyCredMount');
    try {
      this.credCtrl = new CredentialTrackerController({
        container: mountEl,
        currentUser: this.app.user,
        hideBackButton: true,
        onBack: () => this.app.switchTab('dashboard'),
        onToast: (m, t) => showToast(m, t || 'info')
      });
      if (typeof this.credCtrl.load === 'function') this.credCtrl.load();
      else if (typeof this.credCtrl.render === 'function') this.credCtrl.render();
    } catch (err) {
      mountEl.innerHTML = emptyStateHtml({ icon: 'ph-warning', title: 'Credential tracker unavailable', subtitle: err.message });
    }
  }

  /* ── Full Legacy My Team Directory ────────────────────────────────────── */
  renderMyTeam(body) {
    body.innerHTML = `<div id="rxLegacyTeamMount" class="rx-card rx-card-tight"></div>`;
    const mountEl = body.querySelector('#rxLegacyTeamMount');
    try {
      this.teamCtrl = new MyTeamViewController({
        container: mountEl,
        engineers: this.app.state.engineers || [],
        hideBackButton: true,
        onBack: () => this.app.switchTab('dashboard'),
        onToast: (m, t) => showToast(m, t || 'info')
      });
      this.teamCtrl.render();
    } catch (err) {
      mountEl.innerHTML = emptyStateHtml({ icon: 'ph-warning', title: 'Team view unavailable', subtitle: err.message });
    }
  }

  renderSettings(body) {
    body.innerHTML = `
      <div class="rx-card flex flex-col gap-3">
        <h2 class="rx-card-title">PWA &amp; Navigation Preferences</h2>
        <label class="rx-engineer-chip" style="cursor:pointer;">
          <div>
            <div class="font-semibold text-sm">Optional Swipe Tab Switching</div>
            <div class="text-xs text-muted">Off by default — tapping the bottom dock is primary</div>
          </div>
          <input type="checkbox" id="rxToggleSwipe" ${isSwipeEnabled() ? 'checked' : ''} />
        </label>
        <div class="rx-engineer-chip">
          <div>
            <div class="font-semibold text-sm">Sign Out</div>
            <div class="text-xs text-muted">Clears local auth token and session state</div>
          </div>
          <button type="button" class="rx-btn rx-btn-danger rx-btn-sm" id="btnSettingsLogout">Sign Out</button>
        </div>
      </div>
    `;
    body.querySelector('#rxToggleSwipe')?.addEventListener('change', (e) => {
      setSwipeEnabled(e.target.checked);
      showToast(e.target.checked ? 'Swipe tab switching enabled.' : 'Swipe tab switching disabled.', 'info');
    });
    body.querySelector('#btnSettingsLogout')?.addEventListener('click', () => this.app.logout());
  }
}
