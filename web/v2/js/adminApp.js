/**
 * RosterX Web UI v2 — Admin Operations Console Orchestrator (/v2/index.html)
 */

import { apiGet, apiPost } from './api.js';
import { logout, requireAuth } from './auth.js';
import { currentPeriodKey, monthLabel } from './dateUtils.js';
import { normalizeRosterPayload } from './dataHelpers.js';
import { initTheme } from './theme.js';
import {
  attachOptionalSwipeTabs,
  attachPullToRefresh,
  emptyStateHtml,
  ensureManifestLink,
  escapeHtml,
  formatIstTimestamp,
  initOfflineBanner,
  initPwaInstallBanner,
  initialsOf,
  openCommandPalette,
  openModal,
  registerV2ServiceWorker,
  showToast,
  updateSidebarActivePill
} from './ui.js';
import { DashboardTab } from './tabDashboard.js';
import { TeamTab } from './tabTeam.js';
import { MatrixTab } from './tabMatrix.js';
import { BroadcastTab } from './tabBroadcast.js';
import { MoreHubTab } from './tabMore.js';

const ADMIN_TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'ph-gauge', title: 'Operations Dashboard', subtitle: 'Live shift coverage, trends & rule compliance' },
  { id: 'team', label: 'Team', icon: 'ph-users-three', title: 'Register & Team', subtitle: 'Directory, roles, lifecycle & weekly off anchors' },
  { id: 'matrix', label: 'Roster', icon: 'ph-table', title: 'Roster Matrix', subtitle: 'Monthly 31-day schedule grid (IST)' },
  { id: 'broadcast', label: 'Broadcast', icon: 'ph-megaphone', title: 'Broadcast Console', subtitle: 'Multi-channel announcements & dispatch history' },
  { id: 'diagnostics', label: 'More', icon: 'ph-dots-three-circle', title: 'More Hub & Diagnostics', subtitle: 'Leaves, read-only ledger, credentials & health' }
];

class AdminV2App {
  constructor() {
    this.user = null;
    this.activeTab = 'dashboard';
    this.state = {
      periodKey: currentPeriodKey(),
      roster: null,
      isRosterAvailable: false,
      engineers: null,
      leaveQueue: null,
      swaps: null,
      auditLogs: null,
      serverInfo: null,
      telemetryServer: null,
      telemetryUsers: null
    };
    this.dashboardTab = new DashboardTab(this);
    this.teamTab = new TeamTab(this);
    this.matrixTab = new MatrixTab(this, { readOnly: false });
    this.broadcastTab = new BroadcastTab(this, { readOnly: false });
    this.moreTab = new MoreHubTab(this, { isAdmin: true });
  }

  async init() {
    ensureManifestLink();
    initTheme();
    registerV2ServiceWorker();
    initOfflineBanner(document.getElementById('rxOfflineBanner'));
    initPwaInstallBanner(document.getElementById('rxInstallBanner'));

    this.user = await requireAuth('admin');
    if (!this.user) return;

    this.bindShell();
    this.renderProfile();
    this.mountTabs();
    this.switchTab(this.resolveInitialTab());
    try {
      this.aiAssistant = new RosterAiAssistant(this);
      if (typeof this.aiAssistant.init === 'function') this.aiAssistant.init();
    } catch (_) {}
    await this.refreshAll();

    attachPullToRefresh(() => this.refreshAll());
    attachOptionalSwipeTabs({
      container: document.getElementById('rxMainContent'),
      tabs: ADMIN_TABS,
      getActiveTab: () => this.activeTab,
      onSwitch: (id) => this.switchTab(id),
      rosterTabId: 'matrix'
    });
  }

  resolveInitialTab() {
    const h = (window.location.hash || '').replace('#', '').toLowerCase();
    if (h === 'roster' || h === 'matrix') return 'matrix';
    if (h === 'team') return 'team';
    if (h === 'broadcast' || h === 'notifications') return 'broadcast';
    if (h === 'leave-requests' || h === 'leaves') { this.moreTab.section = 'leaves'; return 'diagnostics'; }
    if (h === 'credentials') { this.moreTab.section = 'credentials'; return 'diagnostics'; }
    if (h === 'diagnostics' || h === 'more') return 'diagnostics';
    return 'dashboard';
  }

  mountTabs() {
    this.dashboardTab.mount(document.getElementById('tabContent_dashboard'));
    this.teamTab.mount(document.getElementById('tabContent_team'));
    this.matrixTab.mount(document.getElementById('tabContent_matrix'));
    this.broadcastTab.mount(document.getElementById('tabContent_broadcast'));
    this.moreTab.mount(document.getElementById('tabContent_diagnostics'));
  }

  bindShell() {
    const sidebar = document.getElementById('rxSidebar');
    const backdrop = document.getElementById('rxDrawerBackdrop');
    const closeDrawer = () => {
      sidebar?.classList.remove('is-open');
      backdrop?.classList.remove('is-open');
    };
    document.getElementById('rxMobileMenuBtn')?.addEventListener('click', () => {
      sidebar?.classList.add('is-open');
      backdrop?.classList.add('is-open');
    });
    backdrop?.addEventListener('click', closeDrawer);

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.switchTab(btn.dataset.tab);
        closeDrawer();
      });
    });

    document.querySelectorAll('[data-ops-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.opsAction;
        closeDrawer();
        if (act === 'leaves') this.openMoreSection('leaves');
        else if (act === 'ai') this.openAiGenerateModal();
        else if (act === 'constraints') { this.openMoreSection('diagnostics'); setTimeout(() => this.moreTab.openConstraintsModal(), 100); }
        else if (act === 'swaps') this.openMoreSection('swaps');
        else if (act === 'credentials') this.openMoreSection('credentials');
        else if (act === 'myteam') this.openMoreSection('myteam');
        else if (act === 'export') this.exportActiveRoster();
        else if (act === 'settings') this.openMoreSection('settings');
      });
    });

    document.getElementById('btnHeaderRefresh')?.addEventListener('click', () => this.refreshAll(true));
    document.getElementById('btnVerifyHealth')?.addEventListener('click', () => this.refreshServerInfo(true));
    document.getElementById('btnTopAddMember')?.addEventListener('click', () => { this.switchTab('team'); this.teamTab.openMemberModal(null); });
    document.getElementById('btnTopAiGenerate')?.addEventListener('click', () => this.openAiGenerateModal());
    document.getElementById('btnTopNotifications')?.addEventListener('click', () => this.openNotificationsModal());
    document.getElementById('btnTopSettings')?.addEventListener('click', () => this.openMoreSection('settings'));
    document.getElementById('btnProfileMenu')?.addEventListener('click', () => this.openProfileModal());
    document.getElementById('btnCommandPalette')?.addEventListener('click', () => this.showPalette());

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.showPalette();
      }
    });
  }

  switchTab(tabId) {
    this.activeTab = tabId;
    const meta = ADMIN_TABS.find((t) => t.id === tabId) || ADMIN_TABS[0];
    document.getElementById('rxPageTitle').textContent = meta.title;
    document.getElementById('rxPageSubtitle').textContent = meta.subtitle;

    ADMIN_TABS.forEach((t) => {
      const panel = document.getElementById(`tabContent_${t.id}`);
      panel?.classList.toggle('hidden', t.id !== tabId);
    });

    let activeSidebarBtn = null;
    document.querySelectorAll('.rx-sidebar [data-tab]').forEach((b) => {
      const isAct = b.dataset.tab === tabId;
      b.classList.toggle('is-active', isAct);
      b.setAttribute('aria-current', isAct ? 'page' : 'false');
      if (isAct) activeSidebarBtn = b;
    });
    updateSidebarActivePill(document.getElementById('rxPrimaryNavList'), activeSidebarBtn);

    const idx = ADMIN_TABS.findIndex((t) => t.id === tabId);
    const dockPill = document.getElementById('rxDockPill');
    if (dockPill && idx >= 0) dockPill.style.transform = `translateX(${idx * 100}%)`;
    document.querySelectorAll('.rx-bottom-dock [data-tab]').forEach((b) => {
      const isAct = b.dataset.tab === tabId;
      b.classList.toggle('is-active', isAct);
      b.setAttribute('aria-current', isAct ? 'page' : 'false');
    });

    this.renderActiveTab();
  }

  openMoreSection(section) {
    this.moreTab.setSection(section);
    this.switchTab('diagnostics');
  }

  renderActiveTab() {
    if (this.activeTab === 'dashboard') this.dashboardTab.render();
    else if (this.activeTab === 'team') this.teamTab.render();
    else if (this.activeTab === 'matrix') this.matrixTab.render();
    else if (this.activeTab === 'broadcast') this.broadcastTab.render();
    else if (this.activeTab === 'diagnostics') this.moreTab.render();
  }

  renderProfile() {
    if (!this.user) return;
    const name = this.user.full_name || this.user.name || this.user.username || 'Admin';
    const av = document.getElementById('rxProfileAvatar');
    if (av) av.textContent = initialsOf(name);
    const nm = document.getElementById('rxProfileName');
    if (nm) nm.textContent = name;
    const rl = document.getElementById('rxProfileRole');
    if (rl) rl.textContent = String(this.user.role || 'admin').toUpperCase();
  }

  getPendingLeaveCount() {
    if (!Array.isArray(this.state.leaveQueue)) return 0;
    return this.state.leaveQueue.filter((r) => String(r?.status || '').toLowerCase() === 'pending').length;
  }

  updateBadges() {
    const pending = this.getPendingLeaveCount();
    document.querySelectorAll('[data-leave-badge]').forEach((el) => {
      el.textContent = pending > 0 ? String(pending) : '';
      el.classList.toggle('hidden', pending === 0);
    });
  }

  async loadPeriod(periodKey) {
    this.state.periodKey = periodKey;
    const [rRes, sRes] = await Promise.all([
      apiGet(`/api/roster/${encodeURIComponent(periodKey)}`),
      apiGet(`/api/swap-carry-forwards/${encodeURIComponent(periodKey)}`)
    ]);
    this.state.roster = rRes.ok ? normalizeRosterPayload(rRes.data, periodKey) : null;
    this.state.rosterStatus = String(rRes.data?.document?.status || rRes.data?.status || 'published').toLowerCase();
    this.state.isRosterAvailable = Boolean(this.state.roster?.available);
    this.state.swapsRaw = (sRes.ok && sRes.data) ? sRes.data : {};
    if (sRes.ok && sRes.data) {
      const ci = Array.isArray(sRes.data.carried_in) ? sRes.data.carried_in : [];
      const co = Array.isArray(sRes.data.carried_out) ? sRes.data.carried_out : [];
      const legacy = Array.isArray(sRes.data.records) ? sRes.data.records : (Array.isArray(sRes.data.carry_forwards) ? sRes.data.carry_forwards : []);
      this.state.swaps = [...ci, ...co, ...legacy];
    } else {
      this.state.swaps = null;
    }
    this.renderActiveTab();
  }

  async refreshServerInfo(toast = false) {
    const res = await apiGet('/api/server-info');
    this.state.serverInfo = res.ok ? res.data : null;
    const dot = document.getElementById('rxStatusDot');
    const pill = document.getElementById('rxStatusPill');
    const title = document.getElementById('rxStatusTitle');
    const meta = document.getElementById('rxStatusMeta');
    if (res.ok && res.data) {
      const atlasUp = String(res.data.atlas_status || '').toLowerCase().includes('connected') || res.data.latency_ms > 0;
      if (dot) dot.className = `rx-status-dot ${atlasUp ? 'is-live' : 'is-unavailable'}`;
      if (pill) pill.textContent = atlasUp ? 'Connected' : 'Degraded';
      if (title) title.textContent = atlasUp ? 'API & Atlas Connected' : 'Atlas Status Unavailable';
      if (meta) meta.textContent = `Sync: ${formatIstTimestamp(res.data.timestamp || Date.now())}\nPing: ${res.data.latency_ms ? `${res.data.latency_ms} ms` : 'Unavailable'} • Uptime: ${res.data.uptime_formatted || '—'}`;
      if (toast) showToast('Health check verified.', 'success');
    } else {
      if (dot) dot.className = 'rx-status-dot is-offline';
      if (pill) pill.textContent = 'Unavailable';
      if (title) title.textContent = 'Status Unavailable';
      if (meta) meta.textContent = 'Could not reach /api/server-info right now.';
      if (toast) showToast('Health check unavailable.', 'warning');
    }
  }

  async refreshLeaves() {
    const res = await apiGet('/api/leave/admin-queue');
    this.state.leaveQueue = res.ok ? (res.data?.requests || res.data?.queue || res.data?.items || []) : null;
    this.updateBadges();
  }

  async refreshNotifications() {
    const res = await apiGet('/api/notifications');
    this.state.auditLogs = res.ok ? (res.data?.notifications || res.data?.items || []) : null;
  }

  async refreshAll(toast = false) {
    const refreshBtn = document.getElementById('btnHeaderRefresh');
    refreshBtn?.classList.add('is-spinning');
    const [engRes, telSrv, telUsr] = await Promise.all([
      apiGet('/api/engineers'),
      apiGet('/api/telemetry/server'),
      apiGet('/api/telemetry/users'),
      this.loadPeriod(this.state.periodKey),
      this.refreshLeaves(),
      this.refreshNotifications(),
      this.refreshServerInfo(false)
    ]);
    this.state.engineers = engRes.ok ? (engRes.data?.documents || engRes.data?.engineers || engRes.data?.data || []) : null;
    this.state.telemetryServer = telSrv.ok ? (telSrv.data?.data || telSrv.data) : null;
    this.state.telemetryUsers = telUsr.ok ? (telUsr.data?.data || telUsr.data) : null;
    refreshBtn?.classList.remove('is-spinning');
    this.renderActiveTab();
    if (toast) showToast('Live data refreshed.', 'success');
  }

  async exportActiveRoster() {
    const roster = this.state.roster;
    if (!roster || !roster.available) {
      showToast('No roster data loaded to export.', 'warning');
      return;
    }
    if (!window.ExcelJS) {
      showToast('Local ExcelJS library unavailable.', 'error');
      return;
    }
    const wb = new window.ExcelJS.Workbook();
    const ws = wb.addWorksheet(roster.periodKey);
    const header = ['Member', 'Status', ...Array.from({ length: roster.totalDays }, (_, i) => String(i + 1))];
    ws.addRow(header);
    roster.rows.forEach((r) => {
      ws.addRow([r.name, r.status, ...Array.from({ length: roster.totalDays }, (_, i) => r.shifts[i + 1] || '')]);
    });
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `RosterX_${roster.periodKey}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast(`Exported ${a.download}`, 'success');
  }

  openAiGenerateModal() {
    const modal = openModal({
      title: 'AI Roster Generate',
      subtitle: `Generate shifts for ${monthLabel(this.state.periodKey)} via /api/ai/generate`,
      bodyHtml: `
        <div class="flex flex-col gap-3">
          <label class="rx-field">
            <span class="rx-label">Temporary Directives (Optional)</span>
            <textarea id="rxAiPromptInput" class="rx-textarea" rows="3" placeholder="Optional operational instructions for this month…"></textarea>
          </label>
          <p class="text-xs text-muted">Generated drafts are previewed before saving.</p>
        </div>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Cancel</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnRunAiGen">Run Generator</button>
      `
    });
    modal.el.querySelector('#btnRunAiGen')?.addEventListener('click', async () => {
      const btn = modal.el.querySelector('#btnRunAiGen');
      btn.disabled = true;
      btn.textContent = 'Generating…';
      const prompt = modal.el.querySelector('#rxAiPromptInput').value.trim();
      const res = await apiPost('/api/ai/generate', { month_id: this.state.periodKey, prompt });
      btn.disabled = false;
      btn.textContent = 'Run Generator';
      if (res.ok) {
        showToast('AI draft generated.', 'success');
        modal.close();
        await this.refreshAll();
      } else {
        showToast(res.error || 'AI generation unavailable.', 'error');
      }
    });
  }

  openNotificationsModal() {
    const pending = this.getPendingLeaveCount();
    const list = this.state.auditLogs;
    openModal({
      title: 'Notifications',
      subtitle: `${pending} pending leave request${pending === 1 ? '' : 's'}`,
      bodyHtml: `
        ${pending > 0 ? `<div class="rx-alert is-info mb-3"><i class="ph ph-calendar-check"></i><span>${pending} leave request(s) awaiting review in More Hub.</span></div>` : ''}
        ${!Array.isArray(list) || list.length === 0
          ? emptyStateHtml({ icon: 'ph-bell-slash', title: 'No recent notifications', subtitle: '' })
          : `<div class="flex flex-col gap-2" style="max-height:320px;overflow-y:auto;">${list.slice(0, 15).map((n) => `
              <div class="rx-engineer-chip" style="flex-direction:column;align-items:flex-start;gap:3px;">
                <span class="font-semibold text-xs">${escapeHtml(n.title || 'Update')}</span>
                <span class="text-xs text-muted">${escapeHtml(n.message || n.raw_message || '')}</span>
              </div>
            `).join('')}</div>`}
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>
        <button type="button" class="rx-btn rx-btn-primary" id="btnNotifGoLeaves">Open Leave Queue</button>
      `
    }).el.querySelector('#btnNotifGoLeaves')?.addEventListener('click', () => {
      document.getElementById('rxModal')?.remove();
      this.openMoreSection('leaves');
    });
  }

  openProfileModal() {
    const modal = openModal({
      title: 'Administrator Profile',
      subtitle: this.user?.username || '',
      bodyHtml: `
        <div class="flex flex-col gap-3">
          <div class="flex items-center gap-3">
            <span class="rx-avatar" style="width:46px;height:46px;font-size:1rem;">${escapeHtml(initialsOf(this.user?.full_name || this.user?.name || this.user?.username))}</span>
            <div>
              <div class="font-bold">${escapeHtml(this.user?.full_name || this.user?.name || this.user?.username || 'Admin')}</div>
              <div class="text-xs text-muted">${escapeHtml(this.user?.email || 'No email set')} • ${escapeHtml(this.user?.role || 'admin')}</div>
            </div>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>
        <button type="button" class="rx-btn rx-btn-danger" id="btnProfileLogout">Sign Out</button>
      `
    });
    modal.el.querySelector('#btnProfileLogout')?.addEventListener('click', () => logout());
  }

  showPalette() {
    const items = [
      ...ADMIN_TABS.map((t) => ({ label: t.title, group: 'Tab', icon: t.icon, action: () => this.switchTab(t.id) })),
      { label: 'Leave Requests Queue', group: 'Ops', icon: 'ph-calendar-check', action: () => this.openMoreSection('leaves') },
      { label: 'Swaps Ledger (Read-Only)', group: 'Ops', icon: 'ph-arrows-left-right', action: () => this.openMoreSection('swaps') },
      { label: 'Credential Tracker', group: 'Ops', icon: 'ph-key', action: () => this.openMoreSection('credentials') },
      { label: 'My Team Directory', group: 'Ops', icon: 'ph-users-three', action: () => this.openMoreSection('myteam') },
      { label: 'Export Roster XLSX', group: 'Action', icon: 'ph-file-xls', action: () => this.exportActiveRoster() },
      { label: 'AI Roster Generate', group: 'Action', icon: 'ph-sparkle', action: () => this.openAiGenerateModal() },
      ...((this.state.engineers || []).map((m) => ({
        label: m.full_name || m.name || m.username,
        group: 'Team',
        icon: 'ph-user',
        action: () => { this.switchTab('team'); this.teamTab.openMemberModal(m); }
      })))
    ];
    openCommandPalette(items);
  }

  logout() {
    logout();
  }
}

window.rosterV2Admin = new AdminV2App();
window.rosterV2Admin.init();
