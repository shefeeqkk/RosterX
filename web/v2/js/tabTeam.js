/**
 * RosterX Web UI v2 — Team Directory & Register Tab
 * Supports search, lifecycle filter, Add/Edit/Delete Member, and direct jump to Credential Tracker.
 */

import { apiPost } from './api.js';
import { emptyStateHtml, escapeHtml, initialsOf, openModal, showToast } from './ui.js';

export class TeamTab {
  constructor(app) {
    this.app = app;
    this.el = null;
    this.search = '';
    this.statusFilter = 'all';
  }

  mount(container) {
    this.el = container;
    this.el.innerHTML = `
      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">Register &amp; Team Directory</h2>
            <p class="rx-card-subtitle">Manage members, roles, lifecycle statuses, and weekly-off anchors</p>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnTeamOffsAudit">
              <i class="ph ph-calendar-check" aria-hidden="true"></i> Monthly Offs Audit
            </button>
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnTeamOpenCreds">
              <i class="ph ph-key" aria-hidden="true"></i> Credential Tracker
            </button>
            <button type="button" class="rx-btn rx-btn-success-outline rx-btn-sm rx-pressable" id="btnTeamAddMember">
              <i class="ph ph-user-plus" aria-hidden="true"></i> Add Member
            </button>
          </div>
        </div>

        <div class="flex items-center gap-2 flex-wrap mb-4">
          <input id="teamSearchInput" type="search" class="rx-input" style="max-width:280px;" placeholder="Filter by name, username, role…" />
          <div class="rx-segmented" role="group" aria-label="Status filter">
            ${['all', 'Active', 'Notice Period', 'Onboarding', 'Resigned'].map((s) => `
              <button type="button" class="rx-seg-btn ${this.statusFilter === s ? 'is-active' : ''}" data-status-filter="${s}">
                ${s === 'all' ? 'All' : s}
              </button>
            `).join('')}
          </div>
        </div>

        <div id="tabTeamDirectoryList"></div>
      </div>
    `;

    this.el.querySelector('#teamSearchInput')?.addEventListener('input', (e) => {
      this.search = e.target.value;
      this.render();
    });
    this.el.querySelectorAll('[data-status-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.statusFilter = btn.dataset.statusFilter;
        this.el.querySelectorAll('[data-status-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
        this.render();
      });
    });
    this.el.querySelector('#btnTeamAddMember')?.addEventListener('click', () => this.openMemberModal(null));
    this.el.querySelector('#btnTeamOpenCreds')?.addEventListener('click', () => this.app.openMoreSection('credentials'));
    this.el.querySelector('#btnTeamOffsAudit')?.addEventListener('click', () => this.openMonthlyOffsAuditModal());
  }

  openMonthlyOffsAuditModal() {
    const roster = this.app.state.roster;
    if (!roster || !roster.available) {
      openModal({
        title: 'Monthly Offs Audit',
        subtitle: 'No active roster loaded',
        bodyHtml: emptyStateHtml({ icon: 'ph-calendar-x', title: 'Not enough data yet', subtitle: 'Load a monthly roster to audit OFF/SW/L counts.' }),
        footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
      });
      return;
    }
    const rowsHtml = roster.rows.map((r) => {
      const vals = Object.values(r.shifts);
      const offs = vals.filter((v) => v === 'OFF').length;
      const swaps = vals.filter((v) => String(v).startsWith('SW')).length;
      const leaves = vals.filter((v) => v === 'L').length;
      const ns = vals.filter((v) => v === 'NS').length;
      return `<tr>
        <td class="font-semibold">${escapeHtml(r.name)}</td>
        <td class="text-center tabular-nums">${offs}</td>
        <td class="text-center tabular-nums">${swaps}</td>
        <td class="text-center tabular-nums">${leaves}</td>
        <td class="text-center tabular-nums">${ns}</td>
        <td class="text-center font-bold tabular-nums">${offs + swaps + leaves}</td>
      </tr>`;
    }).join('');
    openModal({
      title: `Monthly Offs Audit — ${roster.periodKey}`,
      subtitle: 'Breakdown of OFF, Swap Off (SW*), Leave (L), and Night Shifts (NS)',
      wide: true,
      bodyHtml: `<div class="rx-table-wrap"><table class="rx-table"><thead><tr><th>Member</th><th class="text-center">OFF</th><th class="text-center">SW*</th><th class="text-center">L</th><th class="text-center">NS</th><th class="text-center">Total Rest/Away</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`,
      footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
    });
  }

  render() {
    if (!this.el) return;
    const listBox = this.el.querySelector('#tabTeamDirectoryList');
    const members = this.app.state.engineers;

    if (!Array.isArray(members)) {
      listBox.innerHTML = emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Directory unavailable', subtitle: 'Could not reach /api/engineers.' });
      return;
    }

    const q = this.search.trim().toLowerCase();
    const filtered = members.filter((m) => {
      if (this.statusFilter !== 'all' && String(m.status || 'Active') !== this.statusFilter) return false;
      if (!q) return true;
      return `${m.name || ''} ${m.full_name || ''} ${m.username || ''} ${m.role || ''} ${m.email || ''}`.toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      listBox.innerHTML = emptyStateHtml({ icon: 'ph-users', title: 'No team members found', subtitle: members.length === 0 ? 'Add your first member to start building rosters.' : 'Try clearing your search or status filter.' });
      return;
    }

    listBox.innerHTML = `
      <div class="rx-table-wrap">
        <table class="rx-table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Role</th>
              <th>Status</th>
              <th>Weekly Offs</th>
              <th>Swap Code</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map((m, idx) => {
              const st = String(m.status || 'Active');
              const stClass = st === 'Active' ? 'is-emerald' : st === 'Resigned' ? 'is-rose' : st === 'Notice Period' ? 'is-amber' : 'is-sky';
              const offs = Array.isArray(m.default_weekly_offs) ? m.default_weekly_offs.join(', ') : '—';
              return `
                <tr>
                  <td>
                    <div class="flex items-center gap-2">
                      <span class="rx-avatar" style="width:32px;height:32px;">${(m.profile_picture || m.avatar_url) ? `<img src="${escapeHtml(m.profile_picture || m.avatar_url)}" alt="" />` : escapeHtml(initialsOf(m.full_name || m.name))}</span>
                      <div class="min-w-0">
                        <div class="font-semibold">${escapeHtml(m.full_name || m.name || m.username || 'Member')}</div>
                        <div class="text-xs text-muted">${escapeHtml(m.username || m.email || '—')}</div>
                      </div>
                    </div>
                  </td>
                  <td><span class="rx-pill is-indigo">${escapeHtml(m.role || 'engineer')}</span></td>
                  <td><span class="rx-pill ${stClass}">${escapeHtml(st)}</span></td>
                  <td class="text-muted">${escapeHtml(offs)}</td>
                  <td class="font-mono text-xs">${escapeHtml(m.swap_code || '—')}</td>
                  <td class="text-right">
                    <div class="inline-flex items-center gap-1">
                      <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" data-edit-idx="${idx}" aria-label="Edit member">
                        <i class="ph ph-pencil-simple" aria-hidden="true"></i> Edit
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    listBox.querySelectorAll('[data-edit-idx]').forEach((btn) => {
      btn.addEventListener('click', () => this.openMemberModal(filtered[Number(btn.dataset.editIdx)]));
    });
  }

  openMemberModal(member = null) {
    const isEdit = Boolean(member);
    const modal = openModal({
      title: isEdit ? 'Edit Team Member' : 'Add Team Member',
      subtitle: 'Changes sync directly with /api/engineers',
      bodyHtml: `
        <form id="rxMemberForm" class="flex flex-col gap-3">
          <div class="rx-bento-even" style="gap:12px;">
            <label class="rx-field">
              <span class="rx-label">Display Name</span>
              <input class="rx-input" name="name" required value="${escapeHtml(member?.name || '')}" placeholder="Team Member" />
            </label>
            <label class="rx-field">
              <span class="rx-label">Username</span>
              <input class="rx-input" name="username" required value="${escapeHtml(member?.username || '')}" ${isEdit ? 'readonly' : ''} placeholder="member_username" />
            </label>
          </div>
          <div class="rx-bento-even" style="gap:12px;">
            <label class="rx-field">
              <span class="rx-label">Email</span>
              <input class="rx-input" type="email" name="email" value="${escapeHtml(member?.email || '')}" placeholder="user@example.com" />
            </label>
            <label class="rx-field">
              <span class="rx-label">Phone</span>
              <input class="rx-input" name="phone" value="${escapeHtml(member?.phone || '')}" placeholder="+1 555-0100" />
            </label>
          </div>
          <div class="rx-bento-even" style="gap:12px;">
            <label class="rx-field">
              <span class="rx-label">Role</span>
              <select class="rx-select" name="role">
                ${['engineer', 'manager', 'admin', 'apprentice'].map((r) => `<option value="${r}" ${String(member?.role || 'engineer').toLowerCase() === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </label>
            <label class="rx-field">
              <span class="rx-label">Status</span>
              <select class="rx-select" name="status">
                ${['Active', 'Onboarding', 'Notice Period', 'Resigned'].map((s) => `<option value="${s}" ${String(member?.status || 'Active') === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="rx-bento-even" style="gap:12px;">
            <label class="rx-field">
              <span class="rx-label">Weekly Off 1</span>
              <select class="rx-select" name="off1">
                ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `<option value="${d}" ${(member?.default_weekly_offs?.[0] || 'Saturday') === d ? 'selected' : ''}>${d}</option>`).join('')}
              </select>
            </label>
            <label class="rx-field">
              <span class="rx-label">Weekly Off 2</span>
              <select class="rx-select" name="off2">
                ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `<option value="${d}" ${(member?.default_weekly_offs?.[1] || 'Sunday') === d ? 'selected' : ''}>${d}</option>`).join('')}
              </select>
            </label>
          </div>
        </form>
      `,
      footerHtml: `
        ${isEdit ? `<button type="button" class="rx-btn rx-btn-danger" id="btnDeleteMember" style="margin-right:auto;">Delete</button>` : ''}
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnSaveMember">${isEdit ? 'Save Changes' : 'Add Member'}</button>
      `
    });

    modal.el.querySelector('#btnSaveMember')?.addEventListener('click', async () => {
      const form = modal.el.querySelector('#rxMemberForm');
      if (!form.reportValidity()) return;
      const fd = new FormData(form);
      const payload = {
        ...(member || {}),
        name: String(fd.get('name')).trim(),
        full_name: String(fd.get('name')).trim(),
        username: String(fd.get('username')).trim().toLowerCase(),
        email: String(fd.get('email')).trim(),
        phone: String(fd.get('phone')).trim(),
        role: String(fd.get('role')),
        status: String(fd.get('status')),
        default_weekly_offs: [String(fd.get('off1')), String(fd.get('off2'))]
      };
      const res = await apiPost('/api/engineers', payload);
      if (res.ok) {
        showToast(isEdit ? 'Member updated.' : 'Member added.', 'success');
        modal.close();
        await this.app.refreshAll();
      } else {
        showToast(res.error || 'Could not save member.', 'error');
      }
    });

    modal.el.querySelector('#btnDeleteMember')?.addEventListener('click', async () => {
      const res = await apiPost('/api/engineers/delete', { username: member.username, id: member.id || member._id });
      if (res.ok) {
        showToast('Member removed.', 'success');
        modal.close();
        await this.app.refreshAll();
      } else {
        showToast(res.error || 'Could not delete member.', 'error');
      }
    });
  }
}
