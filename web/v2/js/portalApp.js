/**
 * RosterX Web UI v2 — Engineer & Manager Portal Orchestrator (/v2/user-portal.html)
 *
 * Role-adaptive 5-tab navigation:
 * - Engineer/Apprentice: Dashboard, Team Shifts, My Calendar, Month Roster, More
 * - Manager: Dashboard, Team Shifts, Broadcast, Month Roster, More
 * Bottom-left gradient status card shows live Current / Next IST shift from real /api/roster.
 */

import { apiGet } from './api.js';
import { logout, requireAuth } from './auth.js';
import { currentPeriodKey, getIstNow, monthLabel } from './dateUtils.js';
import { computeCurrentOrNextShift, normalizeRosterPayload } from './dataHelpers.js';
import { initTheme } from './theme.js';
import { openCalendarSyncModal } from './calendarSync.js';
import {
  attachOptionalSwipeTabs,
  attachPullToRefresh,
  emptyStateHtml,
  ensureManifestLink,
  escapeHtml,
  initOfflineBanner,
  initPwaInstallBanner,
  initialsOf,
  openModal,
  registerV2ServiceWorker,
  shiftBadgeHtml,
  showToast,
  updateSidebarActivePill
} from './ui.js';
import { MatrixTab } from './tabMatrix.js';
import { BroadcastTab } from './tabBroadcast.js';
import { MoreHubTab } from './tabMore.js';

class PortalV2App {
  constructor() {
    this.user = null;
    this.isManager = false;
    this.tabs = [];
    this.activeTab = 'dashboard';
    this.state = {
      periodKey: currentPeriodKey(),
      roster: null,
      engineers: null,
      leaveQueue: null,
      auditLogs: null
    };
    this.matrixTab = null;
    this.broadcastTab = null;
    this.moreTab = null;
  }

  async init() {
    ensureManifestLink();
    initTheme();
    registerV2ServiceWorker();
    initOfflineBanner(document.getElementById('rxOfflineBanner'));
    initPwaInstallBanner(document.getElementById('rxInstallBanner'));

    this.user = await requireAuth('any');
    if (!this.user) return;
    this.isManager = String(this.user.role || '').toLowerCase() === 'manager';

    this.tabs = this.isManager
      ? [
          { id: 'dashboard', label: 'Dashboard', icon: 'ph-squares-four', title: 'Shift Dashboard' },
          { id: 'team_shifts', label: 'Team Shifts', icon: 'ph-users-three', title: 'Today\'s Team Shifts' },
          { id: 'broadcast', label: 'Broadcast', icon: 'ph-megaphone', title: 'Broadcast & Alerts' },
          { id: 'month_roster', label: 'Roster', icon: 'ph-grid-four', title: 'Month Roster' },
          { id: 'more', label: 'More', icon: 'ph-dots-three', title: 'More Hub' }
        ]
      : [
          { id: 'dashboard', label: 'Dashboard', icon: 'ph-squares-four', title: 'My Shift Dashboard' },
          { id: 'team_shifts', label: 'Team Shifts', icon: 'ph-users-three', title: 'Today\'s Team Shifts' },
          { id: 'my_calendar', label: 'Calendar', icon: 'ph-calendar-blank', title: 'My Shift Calendar' },
          { id: 'month_roster', label: 'Roster', icon: 'ph-grid-four', title: 'Month Roster' },
          { id: 'more', label: 'More', icon: 'ph-dots-three', title: 'More Hub' }
        ];

    this.matrixTab = new MatrixTab(this, { readOnly: true });
    this.broadcastTab = new BroadcastTab(this, { readOnly: !this.isManager });
    this.moreTab = new MoreHubTab(this, { isAdmin: false });

    this.renderNav();
    this.renderProfile();
    this.bindShell();

    this.matrixTab.mount(document.getElementById('panel_month_roster'));
    if (this.isManager) this.broadcastTab.mount(document.getElementById('panel_broadcast'));
    this.moreTab.mount(document.getElementById('panel_more'));

    this.switchTab('dashboard');
    await this.refreshAll();

    attachPullToRefresh(() => this.refreshAll());
    attachOptionalSwipeTabs({
      container: document.getElementById('rxMainContent'),
      tabs: this.tabs,
      getActiveTab: () => this.activeTab,
      onSwitch: (id) => this.switchTab(id),
      rosterTabId: 'month_roster'
    });
  }

  renderNav() {
    const sideList = document.getElementById('rxPrimaryNavList');
    if (sideList) {
      sideList.innerHTML = this.tabs.map((t) => `
        <button type="button" class="rx-nav-item rx-pressable" data-tab="${t.id}">
          <i class="ph ${t.icon}" aria-hidden="true"></i>
          <span>${escapeHtml(t.label)}</span>
          ${t.id === 'more' ? `<span class="rx-nav-badge hidden" data-leave-badge></span>` : ''}
        </button>
      `).join('');
    }
    const dock = document.getElementById('rxDockInner');
    if (dock) {
      dock.innerHTML = `<div class="rx-dock-pill" id="rxDockPill" aria-hidden="true"></div>` + this.tabs.map((t) => `
        <button type="button" class="rx-dock-btn" data-tab="${t.id}">
          <i class="ph ${t.icon}" aria-hidden="true"></i>
          <span>${escapeHtml(t.label)}</span>
          ${t.id === 'more' ? `<span class="rx-dock-dot-badge hidden" data-leave-badge></span>` : ''}
        </button>
      `).join('');
    }
  }

  bindShell() {
    const sidebar = document.getElementById('rxSidebar');
    const backdrop = document.getElementById('rxDrawerBackdrop');
    const closeDrawer = () => { sidebar?.classList.remove('is-open'); backdrop?.classList.remove('is-open'); };

    document.getElementById('rxMobileMenuBtn')?.addEventListener('click', () => {
      sidebar?.classList.add('is-open');
      backdrop?.classList.add('is-open');
    });
    backdrop?.addEventListener('click', closeDrawer);

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => { this.switchTab(btn.dataset.tab); closeDrawer(); });
    });

    document.querySelectorAll('[data-more-shortcut]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeDrawer();
        this.moreTab.setSection(btn.dataset.moreShortcut);
        this.switchTab('more');
      });
    });

    document.getElementById('btnHeaderRefresh')?.addEventListener('click', () => this.refreshAll(true));
    document.getElementById('btnProfileMenu')?.addEventListener('click', () => this.openProfileModal());
    document.getElementById('btnShiftCardAction')?.addEventListener('click', () => this.switchTab(this.isManager ? 'month_roster' : 'my_calendar'));
  }

  renderProfile() {
    const name = this.user?.full_name || this.user?.name || this.user?.username || 'Member';
    document.getElementById('rxProfileAvatar').textContent = initialsOf(name);
    document.getElementById('rxProfileName').textContent = name;
    document.getElementById('rxProfileRole').textContent = String(this.user?.role || 'engineer').toUpperCase();
  }

  switchTab(tabId) {
    this.activeTab = tabId;
    const meta = this.tabs.find((t) => t.id === tabId) || this.tabs[0];
    document.getElementById('rxPageTitle').textContent = meta.title;
    document.getElementById('rxPageSubtitle').textContent = monthLabel(this.state.periodKey);

    ['dashboard', 'team_shifts', 'my_calendar', 'broadcast', 'month_roster', 'more'].forEach((p) => {
      document.getElementById(`panel_${p}`)?.classList.toggle('hidden', p !== tabId);
    });

    let activeBtn = null;
    document.querySelectorAll('.rx-sidebar [data-tab]').forEach((b) => {
      const act = b.dataset.tab === tabId;
      b.classList.toggle('is-active', act);
      if (act) activeBtn = b;
    });
    updateSidebarActivePill(document.getElementById('rxPrimaryNavList'), activeBtn);

    const idx = this.tabs.findIndex((t) => t.id === tabId);
    const pill = document.getElementById('rxDockPill');
    if (pill && idx >= 0) pill.style.transform = `translateX(${idx * 100}%)`;
    document.querySelectorAll('.rx-bottom-dock [data-tab]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.tab === tabId);
    });

    this.renderActiveTab();
  }

  renderActiveTab() {
    if (this.activeTab === 'dashboard') this.renderDashboard();
    else if (this.activeTab === 'team_shifts') this.renderTeamShifts();
    else if (this.activeTab === 'my_calendar') this.renderMyCalendar();
    else if (this.activeTab === 'broadcast') this.broadcastTab.render();
    else if (this.activeTab === 'month_roster') this.matrixTab.render();
    else if (this.activeTab === 'more') this.moreTab.render();
  }

  getPendingLeaveCount() {
    if (!Array.isArray(this.state.leaveQueue)) return 0;
    return this.state.leaveQueue.filter((r) => String(r?.status || '').toLowerCase() === 'pending').length;
  }

  updateShiftCard() {
    const shift = computeCurrentOrNextShift(this.state.roster, this.user?.username);
    const dot = document.getElementById('rxShiftDot');
    const pill = document.getElementById('rxShiftPill');
    const title = document.getElementById('rxShiftTitle');
    const meta = document.getElementById('rxShiftMeta');
    if (!shift) {
      if (dot) dot.className = 'rx-status-dot is-unavailable';
      if (pill) pill.textContent = 'Unavailable';
      if (title) title.textContent = 'Shift Data Unavailable';
      if (meta) meta.textContent = 'No live shift assigned for today yet.';
      return;
    }
    if (dot) dot.className = `rx-status-dot ${shift.state === 'On Duty Now' ? 'is-live' : ''}`;
    if (pill) pill.textContent = shift.state;
    if (title) title.textContent = `${shift.code} — ${shift.label}`;
    if (meta) meta.textContent = `${shift.window}\n${shift.countdown}`;
  }

  renderDashboard() {
    const panel = document.getElementById('panel_dashboard');
    const shift = computeCurrentOrNextShift(this.state.roster, this.user?.username);
    const notes = this.state.auditLogs;
    panel.innerHTML = `
      <div class="rx-bento-2">
        <div class="rx-card">
          <div class="rx-card-header">
            <div>
              <h2 class="rx-card-title">My Shift Status (IST)</h2>
              <p class="rx-card-subtitle">${escapeHtml(monthLabel(this.state.periodKey))}</p>
            </div>
            ${shift ? shiftBadgeHtml(shift.code) : `<span class="rx-pill is-neutral">Unavailable</span>`}
          </div>
          ${shift ? `
            <div class="text-2xl font-bold mb-1">${escapeHtml(shift.label)}</div>
            <div class="text-sm text-muted">${escapeHtml(shift.state)} • ${escapeHtml(shift.window)}</div>
            <div class="rx-pill is-indigo mt-3">${escapeHtml(shift.countdown)}</div>
          ` : emptyStateHtml({ icon: 'ph-calendar-x', title: 'Not enough data yet', subtitle: 'Your live roster shifts could not be loaded for this period.' })}
        </div>
        <div class="rx-card flex flex-col gap-2">
          <h2 class="rx-card-title mb-2">Quick Links</h2>
          <button type="button" class="rx-action-tile rx-pressable" data-ql="leaves">
            <span class="rx-icon-tile is-sky"><i class="ph ph-calendar-check"></i></span>
            <div class="flex-1 min-w-0">
              <div class="rx-action-tile-title">Leave Requests</div>
              <div class="rx-action-tile-sub">${this.getPendingLeaveCount()} pending</div>
            </div>
          </button>
          <button type="button" class="rx-action-tile rx-pressable" data-ql="myteam" style="background:var(--rx-primary-soft);border-color:var(--rx-primary-soft-border);color:var(--rx-primary-text);">
            <span class="rx-icon-tile is-indigo"><i class="ph ph-users-three"></i></span>
            <div class="flex-1 min-w-0">
              <div class="rx-action-tile-title">My Team</div>
              <div class="rx-action-tile-sub" style="color:var(--rx-primary-text);">View directory &amp; weekly offs</div>
            </div>
          </button>
        </div>
      </div>

      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">Recent Alerts &amp; Broadcasts</h2>
            <p class="rx-card-subtitle">Live feed from /api/notifications</p>
          </div>
        </div>
        ${!Array.isArray(notes) ? emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Alerts unavailable', subtitle: 'Could not reach /api/notifications.' })
          : notes.length === 0 ? emptyStateHtml({ icon: 'ph-bell', title: 'All caught up', subtitle: 'No recent alerts.' })
          : `<div class="flex flex-col gap-2">${notes.slice(0, 8).map((n) => `
              <div class="rx-engineer-chip" style="flex-direction:column;align-items:flex-start;gap:3px;">
                <span class="font-semibold text-xs">${escapeHtml(n.title || 'Update')}</span>
                <span class="text-xs text-muted">${escapeHtml(n.message || n.raw_message || '')}</span>
              </div>
            `).join('')}</div>`}
      </div>
    `;
    panel.querySelectorAll('[data-ql]').forEach((btn) => {
      btn.addEventListener('click', () => { this.moreTab.setSection(btn.dataset.ql); this.switchTab('more'); });
    });
  }

  renderTeamShifts() {
    const panel = document.getElementById('panel_team_shifts');
    const roster = this.state.roster;
    const day = getIstNow().getDate();
    if (!roster || !roster.available) {
      panel.innerHTML = `<div class="rx-card">${emptyStateHtml({ icon: 'ph-users', title: 'Not enough data yet', subtitle: 'Today\'s team shifts are unavailable.' })}</div>`;
      return;
    }
    panel.innerHTML = `
      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">Today's Team Shifts</h2>
            <p class="rx-card-subtitle">Day ${day} • ${escapeHtml(monthLabel(roster.periodKey))} (IST) — tap member for details</p>
          </div>
        </div>
        <div class="rx-bento-3">
          ${roster.rows.map((r, i) => `
            <button type="button" class="rx-engineer-chip rx-pressable" data-member-detail="${i}" style="cursor:pointer;">
              <span class="truncate">${escapeHtml(r.name)}</span>
              ${shiftBadgeHtml(r.shifts[day] || '')}
            </button>
          `).join('')}
        </div>
      </div>
    `;
    panel.querySelectorAll('[data-member-detail]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = roster.rows[Number(btn.dataset.memberDetail)];
        if (!r) return;
        const meta = (this.state.engineers || []).find((e) => (e.username || '').toLowerCase() === r.username) || {};
        openModal({
          title: meta.full_name || r.name,
          subtitle: `${r.role} • ${r.status}`,
          bodyHtml: `
            <div class="flex flex-col gap-2 text-sm">
              <div class="rx-engineer-chip"><span>Today (Day ${day})</span>${shiftBadgeHtml(r.shifts[day] || '')}</div>
              <div class="rx-engineer-chip"><span>Weekly Offs</span><span class="text-xs text-muted">${escapeHtml((meta.default_weekly_offs || []).join(', ') || '—')}</span></div>
              <div class="rx-engineer-chip"><span>Email</span><span class="text-xs text-muted">${escapeHtml(meta.email || '—')}</span></div>
              <div class="rx-engineer-chip"><span>Phone</span><span class="text-xs text-muted">${escapeHtml(meta.phone || '—')}</span></div>
            </div>
          `,
          footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
        });
      });
    });
  }

  renderMyCalendar() {
    const panel = document.getElementById('panel_my_calendar');
    const roster = this.state.roster;
    const uname = String(this.user?.username || '').toLowerCase();
    const row = roster?.rows?.find((r) => r.username === uname || r.name.toLowerCase() === uname);
    if (!roster?.available || !row) {
      panel.innerHTML = `<div class="rx-card">${emptyStateHtml({ icon: 'ph-calendar-blank', title: 'Not enough data yet', subtitle: 'No personal calendar entries found for this month.' })}</div>`;
      return;
    }
    panel.innerHTML = `
      <div class="rx-card">
        <div class="rx-card-header">
          <div>
            <h2 class="rx-card-title">My Shift Calendar</h2>
            <p class="rx-card-subtitle">${escapeHtml(monthLabel(roster.periodKey))} (IST)</p>
          </div>
          <button type="button" class="rx-btn rx-btn-primary rx-btn-sm rx-pressable" id="btnPortalCalendarSync">
            <i class="ph ph-calendar-plus" aria-hidden="true"></i> Sync Calendar (.ics / Google)
          </button>
        </div>
        <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:8px;">
          ${Array.from({ length: roster.totalDays }, (_, i) => {
            const d = i + 1;
            const code = row.shifts[d] || '';
            return `<div class="rx-radar-bucket" style="padding:8px;align-items:center;gap:5px;"><span class="text-xs font-semibold text-muted">Day ${d}</span>${shiftBadgeHtml(code)}</div>`;
          }).join('')}
        </div>
      </div>
    `;
    panel.querySelector('#btnPortalCalendarSync')?.addEventListener('click', () => {
      openCalendarSyncModal({
        engineerName: this.user?.full_name || this.user?.name || row.name,
        username: this.user?.username || row.username,
        year: roster.year,
        month: roster.month,
        dayShiftCodes: row.shifts,
        onToast: (m, t) => showToast(m, t || 'info')
      });
    });
  }

  async loadPeriod(pk) {
    this.state.periodKey = pk;
    const rRes = await apiGet(`/api/roster/${encodeURIComponent(pk)}`);
    this.state.roster = rRes.ok ? normalizeRosterPayload(rRes.data, pk) : null;
    this.state.rosterStatus = String(rRes.data?.document?.status || rRes.data?.status || 'published').toLowerCase();
    this.state.swapsRaw = {};
    this.updateShiftCard();
    this.renderActiveTab();
  }

  async refreshLeaves() {
    const res = await apiGet('/api/leave/my-requests');
    this.state.leaveQueue = res.ok ? (res.data?.requests || res.data?.items || []) : null;
    const pending = this.getPendingLeaveCount();
    document.querySelectorAll('[data-leave-badge]').forEach((el) => {
      el.textContent = pending > 0 ? String(pending) : '';
      el.classList.toggle('hidden', pending === 0);
    });
  }

  async refreshNotifications() {
    const res = await apiGet('/api/notifications');
    this.state.auditLogs = res.ok ? (res.data?.notifications || res.data?.items || []) : null;
  }

  async refreshAll(toast = false) {
    const btn = document.getElementById('btnHeaderRefresh');
    btn?.classList.add('is-spinning');
    const [engRes] = await Promise.all([
      apiGet('/api/engineers'),
      this.loadPeriod(this.state.periodKey),
      this.refreshLeaves(),
      this.refreshNotifications()
    ]);
    this.state.engineers = engRes.ok ? (engRes.data?.documents || engRes.data?.engineers || engRes.data?.data || []) : null;
    btn?.classList.remove('is-spinning');
    this.updateShiftCard();
    this.renderActiveTab();
    if (toast) showToast('Schedule refreshed.', 'success');
  }

  async exportActiveRoster() {
    const roster = this.state.roster;
    if (!roster?.available || !window.ExcelJS) { showToast('Export unavailable.', 'warning'); return; }
    const wb = new window.ExcelJS.Workbook();
    const ws = wb.addWorksheet(roster.periodKey);
    ws.addRow(['Member', ...Array.from({ length: roster.totalDays }, (_, i) => String(i + 1))]);
    roster.rows.forEach((r) => ws.addRow([r.name, ...Array.from({ length: roster.totalDays }, (_, i) => r.shifts[i + 1] || '')]));
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `RosterX_${roster.periodKey}.xlsx`;
    a.click();
    showToast(`Exported ${a.download}`, 'success');
  }

  openProfileModal() {
    const modal = openModal({
      title: 'My Profile',
      subtitle: this.user?.username || '',
      bodyHtml: `<div class="flex items-center gap-3"><span class="rx-avatar" style="width:44px;height:44px;">${escapeHtml(initialsOf(this.user?.full_name || this.user?.name || this.user?.username))}</span><div><div class="font-bold">${escapeHtml(this.user?.full_name || this.user?.name || this.user?.username)}</div><div class="text-xs text-muted">${escapeHtml(this.user?.role || 'engineer')}</div></div></div>`,
      footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button><button type="button" class="rx-btn rx-btn-danger" id="btnPortalLogout">Sign Out</button>`
    });
    modal.el.querySelector('#btnPortalLogout')?.addEventListener('click', () => logout());
  }

  logout() {
    logout();
  }
}

window.rosterV2Portal = new PortalV2App();
window.rosterV2Portal.init();
