/**
 * RosterX Web UI v2 — Broadcast Console Tab
 * Compose multi-channel broadcasts (In-App, Push, Email), pick templates,
 * and inspect real dispatch history from /api/notifications.
 */

import { apiGet, apiPost } from './api.js';
import { emptyStateHtml, escapeHtml, formatIstTimestamp, openModal, showToast } from './ui.js';

export class BroadcastTab {
  constructor(app, { readOnly = false } = {}) {
    this.app = app;
    this.readOnly = readOnly;
    this.el = null;
    this.templates = [];
  }

  mount(container) {
    this.el = container;
    this.el.innerHTML = `
      <div class="rx-bento-2">
        ${this.readOnly ? `
          <div class="rx-card">
            <h2 class="rx-card-title">Team Announcements</h2>
            <p class="rx-card-subtitle mb-3">Latest broadcasts and shift alerts</p>
            <div id="rxBroadcastHistory"></div>
          </div>
        ` : `
          <div class="rx-card">
            <div class="rx-card-header">
              <div>
                <h2 class="rx-card-title">Dispatch Broadcast</h2>
                <p class="rx-card-subtitle">Send targeted updates via In-App, FCM Push, and Email</p>
              </div>
              <span class="rx-icon-tile is-indigo"><i class="ph ph-megaphone" aria-hidden="true"></i></span>
            </div>
            <form id="rxBroadcastForm" class="flex flex-col gap-3">
              <label class="rx-field">
                <span class="rx-label">Template (Optional)</span>
                <select id="rxBroadcastTemplate" class="rx-select"><option value="">Custom message</option></select>
              </label>
              <label class="rx-field">
                <span class="rx-label">Title</span>
                <input id="rxBroadcastTitle" class="rx-input" required placeholder="Shift handoff update…" />
              </label>
              <label class="rx-field">
                <span class="rx-label">Message</span>
                <textarea id="rxBroadcastBody" class="rx-textarea" rows="4" required placeholder="Write your announcement…"></textarea>
              </label>
              <div class="rx-bento-even" style="gap:12px;">
                <label class="rx-field">
                  <span class="rx-label">Priority</span>
                  <select id="rxBroadcastPriority" class="rx-select">
                    <option value="info">Info</option>
                    <option value="shift_update">Shift Update</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>
                <label class="rx-field">
                  <span class="rx-label">Target Audience</span>
                  <select id="rxBroadcastTarget" class="rx-select">
                    <option value="all">All Team Members</option>
                    <option value="admins">Admins &amp; Managers</option>
                  </select>
                </label>
              </div>
              <div class="flex flex-wrap gap-3 text-xs font-medium">
                <label class="flex items-center gap-2"><input type="checkbox" id="rxChInApp" checked /> In-App</label>
                <label class="flex items-center gap-2"><input type="checkbox" id="rxChPush" checked /> FCM Push</label>
                <label class="flex items-center gap-2"><input type="checkbox" id="rxChEmail" /> Email</label>
              </div>
              <div class="flex justify-end">
                <button type="submit" class="rx-btn rx-btn-primary rx-pressable" id="btnSendBroadcast">
                  <i class="ph ph-paper-plane-tilt" aria-hidden="true"></i> Send Broadcast
                </button>
              </div>
            </form>
          </div>
          <div class="rx-card">
            <div class="rx-card-header">
              <div>
                <h2 class="rx-card-title">Dispatch History</h2>
                <p class="rx-card-subtitle">Live feed from /api/notifications</p>
              </div>
            </div>
            <div id="rxBroadcastHistory" style="max-height:480px;overflow-y:auto;"></div>
          </div>
        `}
      </div>
    `;

    if (!this.readOnly) {
      this.loadTemplates();
      this.el.querySelector('#rxBroadcastForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        this.sendBroadcast();
      });
    }
  }

  async loadTemplates() {
    const res = await apiGet('/api/broadcast/templates');
    if (!res.ok) return;
    const list = res.data?.templates || [];
    this.templates = Array.isArray(list) ? list : [];
    const sel = this.el?.querySelector('#rxBroadcastTemplate');
    if (!sel) return;
    sel.innerHTML = `<option value="">Custom message</option>` + this.templates.map((t, i) => `<option value="${i}">${escapeHtml(t.name || t.title || `Template ${i + 1}`)}</option>`).join('');
    sel.addEventListener('change', () => {
      const idx = sel.value;
      if (idx === '') return;
      const tpl = this.templates[Number(idx)];
      if (!tpl) return;
      this.el.querySelector('#rxBroadcastTitle').value = tpl.title || tpl.name || '';
      this.el.querySelector('#rxBroadcastBody').value = tpl.message || tpl.body || '';
    });
  }

  async sendBroadcast() {
    const btn = this.el.querySelector('#btnSendBroadcast');
    btn.disabled = true;
    const payload = {
      title: this.el.querySelector('#rxBroadcastTitle').value.trim(),
      message: this.el.querySelector('#rxBroadcastBody').value.trim(),
      priority: this.el.querySelector('#rxBroadcastPriority').value,
      target: this.el.querySelector('#rxBroadcastTarget').value,
      send_in_app: this.el.querySelector('#rxChInApp').checked,
      send_push: this.el.querySelector('#rxChPush').checked,
      send_email: this.el.querySelector('#rxChEmail').checked
    };
    const res = await apiPost('/api/notifications', payload);
    btn.disabled = false;
    if (res.ok) {
      showToast('Broadcast dispatched.', 'success');
      this.el.querySelector('#rxBroadcastForm').reset();
      await this.app.refreshNotifications();
      this.render();
    } else {
      showToast(res.error || 'Could not dispatch broadcast.', 'error');
    }
  }

  render() {
    const box = this.el?.querySelector('#rxBroadcastHistory');
    if (!box) return;
    const list = this.app.state.auditLogs;
    if (!Array.isArray(list)) {
      box.innerHTML = emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Notifications unavailable', subtitle: 'Could not reach /api/notifications.' });
      return;
    }
    if (list.length === 0) {
      box.innerHTML = emptyStateHtml({ icon: 'ph-megaphone', title: 'No broadcasts dispatched yet', subtitle: 'Sent announcements will appear here.' });
      return;
    }
    box.innerHTML = `<div class="flex flex-col gap-2">${list.slice(0, 30).map((n, idx) => `
      <button type="button" class="rx-engineer-chip rx-pressable" data-bc-detail="${idx}" style="width:100%;text-align:left;flex-direction:column;align-items:flex-start;gap:4px;cursor:pointer;">
        <div class="flex items-center justify-between w-full gap-2">
          <span class="font-semibold text-xs">${escapeHtml(n.title || 'Announcement')}</span>
          <span class="rx-pill is-indigo">${escapeHtml(n.priority || n.category || 'info')}</span>
        </div>
        <p class="text-xs text-muted">${escapeHtml(n.message || n.raw_message || '')}</p>
        <div class="flex items-center justify-between w-full text-xs text-subtle">
          <span>${escapeHtml(n.date_str || formatIstTimestamp(n.created_at || n.timestamp))}</span>
          <span>Push: ${escapeHtml(n.push_dispatched ?? '—')} • Email: ${escapeHtml(n.emails_dispatched ?? '—')}</span>
        </div>
      </button>
    `).join('')}</div>`;
    box.querySelectorAll('[data-bc-detail]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const n = list[Number(btn.dataset.bcDetail)];
        if (!n) return;
        const pendingNames = Array.isArray(n.pending) ? n.pending : [];
        openModal({
          title: n.title || 'Broadcast Details',
          subtitle: n.date_str || formatIstTimestamp(n.created_at || n.timestamp),
          bodyHtml: `
            <div class="flex flex-col gap-3">
              <div class="rx-radar-bucket text-sm">${escapeHtml(n.message || n.raw_message || '')}</div>
              <div class="rx-bento-3">
                <div class="rx-radar-bucket"><div class="text-xs text-muted">In-App</div><div class="font-bold">${n.inapp_delivery ? 'Sent' : '—'}</div></div>
                <div class="rx-radar-bucket"><div class="text-xs text-muted">FCM Push</div><div class="font-bold">${escapeHtml(n.push_dispatched ?? '—')}</div></div>
                <div class="rx-radar-bucket"><div class="text-xs text-muted">Email</div><div class="font-bold">${escapeHtml(n.emails_dispatched ?? '—')}</div></div>
              </div>
              <div class="text-xs text-muted">Pending acknowledgements: <strong>${escapeHtml(n.pending_count ?? pendingNames.length)}</strong></div>
            </div>
          `,
          footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
        });
      });
    });
  }
}
