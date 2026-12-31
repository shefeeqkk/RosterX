/**
 * RosterX Web UI v2 — More Hub & Diagnostics Tab
 * Hosts:
 * - Leave Requests (with live pending badge + admin approve/reject/revoke & engineer apply/list)
 * - Read-Only Swaps Ledger (zero new swap mutation features)
 * - Credential Tracker (reachable for admins/managers)
 * - My Team Directory (reachable for engineers/managers/admins)
 * - Server Telemetry, Atlas ping, RSS memory, live Logs terminal (Admin)
 * - Swipe gesture toggle & PWA settings
 */

import { apiGet, apiPost } from './api.js';
import {
  emptyStateHtml,
  escapeHtml,
  formatIstTimestamp,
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
      { id: 'swaps', label: 'Swaps Ledger (Read-Only)', icon: 'ph-arrows-left-right' },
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
      <div id="rxMoreBody"></div>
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
            <h2 class="rx-card-title">Live Server Logs</h2>
            <p class="rx-card-subtitle">Fetched on demand from /api/server-logs</p>
          </div>
          <div class="flex gap-2">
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
  }

  async openConstraintsModal() {
    const res = await apiGet('/api/constraints');
    const c = res.data?.constraints || res.data || {};
    const modal = openModal({
      title: 'Operational Constraints',
      subtitle: 'Rules sent to /api/constraints',
      bodyHtml: `
        <form id="rxConstraintsForm" class="flex flex-col gap-3">
          <div class="rx-bento-even" style="gap:12px;">
            <label class="rx-field"><span class="rx-label">Night Shift Cap</span><input class="rx-input" type="number" name="max_night_shifts" value="${escapeHtml(c.max_night_shifts ?? 1)}" /></label>
            <label class="rx-field"><span class="rx-label">Min FS Daily</span><input class="rx-input" type="number" name="min_fs" value="${escapeHtml(c.min_fs ?? 1)}" /></label>
          </div>
          <div class="rx-bento-even" style="gap:12px;">
            <label class="rx-field"><span class="rx-label">Min SS Daily</span><input class="rx-input" type="number" name="min_ss" value="${escapeHtml(c.min_ss ?? 1)}" /></label>
            <label class="rx-field"><span class="rx-label">Max Consecutive Days</span><input class="rx-input" type="number" name="max_consecutive_days" value="${escapeHtml(c.max_consecutive_days ?? 6)}" /></label>
          </div>
          <label class="rx-field">
            <span class="rx-label">Custom Directives</span>
            <textarea class="rx-textarea" name="custom_directives" rows="3">${escapeHtml(c.custom_directives || '')}</textarea>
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
        custom_directives: String(fd.get('custom_directives') || '').trim()
      };
      const save = await apiPost('/api/constraints', payload);
      if (save.ok) { showToast('Constraints saved.', 'success'); modal.close(); }
      else showToast(save.error || 'Could not save constraints.', 'error');
    });
  }

  renderLeaves(body) {
    const list = this.app.state.leaveQueue;
    if (this.isAdmin) {
      if (!Array.isArray(list)) {
        body.innerHTML = `<div class="rx-card">${emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Leave queue unavailable', subtitle: 'Could not reach /api/leave/admin-queue.' })}</div>`;
        return;
      }
      body.innerHTML = `
        <div class="rx-card">
          <div class="rx-card-header">
            <div>
              <h2 class="rx-card-title">Leave Requests Queue</h2>
              <p class="rx-card-subtitle">Approving or rejecting triggers an FCM push to the engineer</p>
            </div>
          </div>
          ${list.length === 0 ? emptyStateHtml({ icon: 'ph-check-circle', title: 'No leave requests', subtitle: 'The queue is clear.' }) : `
            <div class="flex flex-col gap-2">
              ${list.map((req) => {
                const st = String(req.status || 'pending').toLowerCase();
                const badgeClass = st === 'pending' ? 'is-amber' : st.includes('approved') ? 'is-emerald' : 'is-rose';
                return `
                  <div class="rx-engineer-chip" style="flex-direction:column;align-items:stretch;gap:8px;padding:12px;">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <span class="font-semibold">${escapeHtml(req.applicant_name || req.engineer_name || req.username || 'Member')}</span>
                        <span class="text-xs text-muted"> • ${escapeHtml((req.dates || []).join(', ') || 'No dates')}</span>
                      </div>
                      <span class="rx-pill ${badgeClass}">${escapeHtml(req.status || 'pending')}</span>
                    </div>
                    ${req.reason ? `<div class="text-xs text-muted">${escapeHtml(req.reason)}</div>` : ''}
                    ${st === 'pending' ? `
                      <div class="flex items-center gap-2 flex-wrap">
                        <button type="button" class="rx-btn rx-btn-success-outline rx-btn-sm" data-leave-act="approve_leave" data-req-id="${escapeHtml(req.request_id || req.id)}">Approve Leave</button>
                        <button type="button" class="rx-btn rx-btn-danger rx-btn-sm" data-leave-act="reject" data-req-id="${escapeHtml(req.request_id || req.id)}">Reject</button>
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;

      body.querySelectorAll('[data-leave-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const action = btn.dataset.leaveAct;
          const request_id = btn.dataset.reqId;
          const res = await apiPost('/api/leave/admin-action', { request_id, action });
          if (res.ok) {
            showToast(action === 'reject' ? 'Request rejected.' : 'Request approved.', 'success');
            await this.app.refreshLeaves();
            this.renderShell();
            this.render();
          } else {
            showToast(res.error || 'Action failed.', 'error');
          }
        });
      });
    } else {
      body.innerHTML = `
        <div class="rx-card">
          <div class="rx-card-header">
            <div>
              <h2 class="rx-card-title">My Leave Requests</h2>
              <p class="rx-card-subtitle">Submitting notifies admins via FCM push</p>
            </div>
            <button type="button" class="rx-btn rx-btn-primary rx-btn-sm" id="btnApplyLeave">
              <i class="ph ph-plus" aria-hidden="true"></i> Apply Leave
            </button>
          </div>
          ${!Array.isArray(list) ? emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Requests unavailable', subtitle: 'Could not reach /api/leave/my-requests.' })
            : list.length === 0 ? emptyStateHtml({ icon: 'ph-calendar-blank', title: 'No requests submitted', subtitle: 'Use Apply Leave to submit a new request.' })
            : `<div class="flex flex-col gap-2">${list.map((r) => `
              <div class="rx-engineer-chip">
                <div class="min-w-0">
                  <div class="font-semibold text-xs">${escapeHtml((r.dates || []).join(', ') || 'Requested dates')}</div>
                  <div class="text-xs text-muted">${escapeHtml(r.reason || '')}</div>
                </div>
                <span class="rx-pill ${String(r.status).includes('approved') ? 'is-emerald' : r.status === 'rejected' ? 'is-rose' : 'is-amber'}">${escapeHtml(r.status || 'pending')}</span>
              </div>
            `).join('')}</div>`}
        </div>
      `;

      body.querySelector('#btnApplyLeave')?.addEventListener('click', () => this.openApplyLeaveModal());
    }
  }

  openApplyLeaveModal() {
    const modal = openModal({
      title: 'Apply Leave Request',
      subtitle: 'Admins receive an FCM push notification immediately',
      bodyHtml: `
        <form id="rxApplyLeaveForm" class="flex flex-col gap-3">
          <label class="rx-field">
            <span class="rx-label">Date (YYYY-MM-DD)</span>
            <input type="date" class="rx-input" name="date" required />
          </label>
          <label class="rx-field">
            <span class="rx-label">Reason</span>
            <textarea class="rx-textarea" name="reason" rows="3" placeholder="Brief reason for leave request…"></textarea>
          </label>
        </form>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnSubmitLeave">Submit Request</button>
      `
    });
    modal.el.querySelector('#btnSubmitLeave')?.addEventListener('click', async () => {
      const form = modal.el.querySelector('#rxApplyLeaveForm');
      if (!form.reportValidity()) return;
      const fd = new FormData(form);
      const res = await apiPost('/api/leave/apply', { dates: [String(fd.get('date'))], reason: String(fd.get('reason') || '').trim() });
      if (res.ok) {
        showToast('Leave request submitted.', 'success');
        modal.close();
        await this.app.refreshLeaves();
        this.renderShell();
        this.render();
      } else {
        showToast(res.error || 'Could not submit request.', 'error');
      }
    });
  }

  async renderSwapsReadOnly(body) {
    body.innerHTML = `<div class="rx-card"><div class="text-sm text-muted">Loading read-only swaps ledger…</div></div>`;
    const res = await apiGet(`/api/swap-carry-forwards/${encodeURIComponent(this.app.state.periodKey)}`);
    const ci = Array.isArray(res.data?.carried_in) ? res.data.carried_in.map((x) => ({ ...x, _dir: 'Carried In' })) : [];
    const co = Array.isArray(res.data?.carried_out) ? res.data.carried_out.map((x) => ({ ...x, _dir: 'Carried Out' })) : [];
    const legacy = Array.isArray(res.data?.records) ? res.data.records : (Array.isArray(res.data?.carry_forwards) ? res.data.carry_forwards : []);
    const items = [...ci, ...co, ...legacy];
    body.innerHTML = `
      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">Swaps Ledger</h2>
            <p class="rx-card-subtitle">Read-only ledger for ${escapeHtml(this.app.state.periodKey)}</p>
          </div>
          <span class="rx-pill is-neutral">Read-Only</span>
        </div>
        ${res.status === 403 ? emptyStateHtml({ icon: 'ph-lock', title: 'Admin-only view', subtitle: 'The cross-month swaps carry-forward ledger is restricted to administrators.' })
          : !res.ok ? emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Ledger unavailable', subtitle: res.error || 'Could not load swap records.' })
          : items.length === 0 ? emptyStateHtml({ icon: 'ph-arrows-left-right', title: 'No swap records yet', subtitle: 'No carry-forward swaps recorded for this month.' })
          : `<div class="rx-table-wrap"><table class="rx-table"><thead><tr><th>Direction</th><th>Source Dates</th><th>Owed By</th><th>Owed To</th><th>Status</th></tr></thead><tbody>
              ${items.map((s) => `<tr>
                <td><span class="rx-pill is-indigo">${escapeHtml(s._dir || 'Swap')}</span></td>
                <td>${escapeHtml(Array.isArray(s.source_dates) ? s.source_dates.join(', ') : (s.date || s.swap_date || '—'))}</td>
                <td>${escapeHtml(s.owed_by_name || s.owed_by || s.requester || '—')}</td>
                <td>${escapeHtml(s.owed_to_name || s.owed_to || s.partner || '—')}</td>
                <td><span class="rx-pill is-neutral">${escapeHtml(s.status || 'recorded')}</span></td>
              </tr>`).join('')}
            </tbody></table></div>`}
      </div>
    `;
  }

  async renderCredentials(body) {
    body.innerHTML = `<div class="rx-card"><div class="text-sm text-muted">Loading credential trackers…</div></div>`;
    const res = await apiGet('/api/credentials/trackers');
    const trackers = res.data?.data?.trackers || res.data?.trackers || res.data?.items || [];
    body.innerHTML = `
      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">Credential Tracker</h2>
            <p class="rx-card-subtitle">Expiration tracking from /api/credentials/trackers</p>
          </div>
        </div>
        ${!res.ok ? emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Credential tracker unavailable', subtitle: res.error || 'Could not reach tracker API.' })
          : trackers.length === 0 ? emptyStateHtml({ icon: 'ph-key', title: 'No credentials tracked', subtitle: 'Tracked certificates and tokens will appear here.' })
          : `<div class="rx-bento-3">${trackers.map((t) => {
              const daysLeft = t.days_remaining ?? t.days_left;
              const pillCls = daysLeft !== undefined && daysLeft <= 7 ? 'is-rose' : daysLeft !== undefined && daysLeft <= 30 ? 'is-amber' : 'is-emerald';
              return `
                <div class="rx-radar-bucket">
                  <div class="rx-radar-head">
                    <span class="truncate">${escapeHtml(t.server_name || t.name || t.label || 'Tracker')}</span>
                    <span class="rx-pill ${pillCls}">${daysLeft !== undefined ? `${daysLeft}d` : '—'}</span>
                  </div>
                  <div class="text-xs text-muted">${escapeHtml(t.username || t.service || t.owner || '—')}</div>
                  <div class="text-xs text-subtle">Expires: ${escapeHtml(t.expiry_date || formatIstTimestamp(t.expires_at))}</div>
                </div>
              `;
            }).join('')}</div>`}
      </div>
    `;
  }

  renderMyTeam(body) {
    const members = this.app.state.engineers;
    body.innerHTML = `
      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">My Team</h2>
            <p class="rx-card-subtitle">Live directory from /api/engineers</p>
          </div>
        </div>
        ${!Array.isArray(members) ? emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Team directory unavailable', subtitle: 'Could not reach /api/engineers.' })
          : members.length === 0 ? emptyStateHtml({ icon: 'ph-users', title: 'No team members listed', subtitle: '' })
          : `<div class="rx-bento-3">${members.map((m) => `
              <div class="rx-radar-bucket">
                <div class="font-semibold text-sm">${escapeHtml(m.full_name || m.name || m.username)}</div>
                <div class="text-xs text-muted">${escapeHtml(m.role || 'engineer')} • ${escapeHtml(m.status || 'Active')}</div>
                <div class="text-xs text-subtle">Off: ${escapeHtml(Array.isArray(m.default_weekly_offs) ? m.default_weekly_offs.join(', ') : '—')}</div>
              </div>
            `).join('')}</div>`}
      </div>
    `;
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
