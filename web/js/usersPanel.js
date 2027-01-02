/**
 * RosterX — Dedicated Users & Devices Panel Controller
 *
 * Groups raw per-device records from /api/telemetry/users into 1 row per unique user
 * (showing the most recently seen device, a "+N devices" badge, and secondary outdated
 * device indicator). Platform, outdated, and search filters match if ANY device on
 * the user satisfies them. Clicking a user opens an accessible 2-tab History popup modal
 * displaying all Devices & Versions plus the latest 50 Activity & Login History events.
 */

import {
  renderUsersTableSkeleton,
  renderHistoryTimelineSkeleton,
  announceLoading,
  setBusy,
  triggerReveal
} from './skeleton.js?v=2.22.0';

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseSemver(ver) {
  const m = String(ver || '').trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}

export function isVersionOlder(reported, latest) {
  const a = parseSemver(reported);
  const b = parseSemver(latest);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] < b[i]) return true;
    if (a[i] > b[i]) return false;
  }
  return false;
}

function formatRelativeTime(epochSec, fallbackStr = '') {
  const ts = Number(epochSec || 0);
  if (!ts || Number.isNaN(ts)) return fallbackStr || 'Never';
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  return `${months} month${months === 1 ? '' : 's'} ago`;
}

function formatIstTimestamp(epochSec, istHint = '', fallbackIso = '') {
  if (istHint) return istHint;
  const ts = Number(epochSec || 0);
  if (!ts || Number.isNaN(ts)) return fallbackIso || '—';
  try {
    const dt = new Date(ts * 1000);
    return `${dt.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    })} IST`;
  } catch {
    return fallbackIso || '—';
  }
}

function formatActionLabel(action) {
  const raw = String(action || 'activity').trim().replace(/[_-]+/g, ' ');
  return raw.replace(/\b\w/g, c => c.toUpperCase());
}

function formatDetailsSummary(details) {
  if (!details || typeof details !== 'object') return '';
  const skip = new Set(['device', 'platform', 'user_agent']);
  const parts = [];
  Object.entries(details).forEach(([k, v]) => {
    if (skip.has(k.toLowerCase())) return;
    if (v === null || v === undefined || v === '') return;
    const val = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (val.length > 80) return;
    parts.push(`${k.replace(/_/g, ' ')}: ${val}`);
  });
  return parts.slice(0, 3).join(' · ');
}

function csvCell(val) {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export class UsersPanelController {
  constructor({ container, onEmailUsers, onFetchUserHistory, onToast }) {
    this.container = container;
    this.onEmailUsers = onEmailUsers || (() => {});
    this.onFetchUserHistory = onFetchUserHistory || null;
    this.onToast = onToast || (() => {});
    this.rawRows = [];
    this.users = [];
    this.latestVersion = '';
    this.platform = 'all';
    this.roleFilter = 'all';
    this.olderOnly = false;
    this.search = '';
    this.selectedKeys = new Set();
    this.loading = false;
    this._hasLoaded = false;
    this._mounted = false;
    this._activeModalUser = null;
    this._activeModalTab = 'devices';
    this._lastTriggerEl = null;
    this._historyReqSeq = 0;
  }

  getUserKey(user) {
    return String(user.username || user.email || user.name || 'user').trim().toLowerCase();
  }

  groupRows(rows) {
    const map = new Map();
    (Array.isArray(rows) ? rows : []).forEach(r => {
      const key = String(r.username || r.email || r.name || 'user').trim().toLowerCase();
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, {
          key,
          id: r.id || r.username || key,
          username: r.username || '',
          name: r.name || r.username || 'User',
          email: r.email || '',
          phone: r.phone || '',
          role: String(r.role || 'engineer').trim().toLowerCase(),
          status: r.status || 'Active',
          devices: []
        });
      }
      const g = map.get(key);
      if (!g.email && r.email) g.email = r.email;
      if (!g.phone && r.phone) g.phone = r.phone;
      if (!g.name && r.name) g.name = r.name;
      if (!g.username && r.username) g.username = r.username;
      if (r.role && g.role === 'engineer' && String(r.role).toLowerCase() !== 'engineer') {
        g.role = String(r.role).trim().toLowerCase();
      }
      if (r.status && g.status === 'Active' && String(r.status).toLowerCase() !== 'active') {
        g.status = r.status;
      }
      g.devices.push({
        platform: String(r.platform || 'Web').trim(),
        device: String(r.device || '—').trim(),
        app_version: String(r.app_version || '').trim(),
        last_seen: Number(r.last_seen || 0),
        last_seen_iso: String(r.last_seen_iso || '').trim(),
        last_seen_ist: String(r.last_seen_ist || '').trim()
      });
    });

    const grouped = Array.from(map.values()).map(g => {
      g.devices.sort((a, b) => Number(b.last_seen || 0) - Number(a.last_seen || 0));
      const primary = g.devices[0] || {
        platform: 'Web',
        device: '—',
        app_version: '',
        last_seen: 0,
        last_seen_iso: ''
      };
      const primaryIsOutdated = Boolean(primary.app_version) && isVersionOlder(primary.app_version, this.latestVersion);
      const otherOutdatedCount = g.devices.slice(1).filter(d => d.app_version && isVersionOlder(d.app_version, this.latestVersion)).length;
      const platforms = Array.from(new Set(g.devices.map(d => d.platform || 'Web')));
      return {
        ...g,
        primary,
        platforms,
        deviceCount: g.devices.length,
        primaryIsOutdated,
        otherOutdatedCount,
        hasOutdatedDevice: primaryIsOutdated || otherOutdatedCount > 0,
        last_seen: primary.last_seen,
        last_seen_iso: primary.last_seen_iso,
        platform: primary.platform,
        device: primary.device,
        app_version: primary.app_version
      };
    });

    grouped.sort((a, b) => Number(b.last_seen || 0) - Number(a.last_seen || 0));
    return grouped;
  }

  setLoading(busy) {
    this.loading = Boolean(busy);
    if (!this._mounted) this.mount();
    if (busy && !this._hasLoaded) {
      this.renderSkeleton();
    }
  }

  setData({ usersDevices = [], latestVersion = '' } = {}) {
    this.rawRows = Array.isArray(usersDevices) ? usersDevices : [];
    this.latestVersion = String(latestVersion || '').trim();
    this.users = this.groupRows(this.rawRows);
    this._hasLoaded = true;
    this.loading = false;
    if (!this._mounted) this.mount();
    this.render({ reveal: true });
  }

  getFilteredUsers() {
    const q = this.search.trim().toLowerCase();
    return this.users.filter(user => {
      if (this.platform !== 'all') {
        const matchesPlat = user.devices.some(d => String(d.platform || 'Web').toLowerCase() === this.platform);
        if (!matchesPlat) return false;
      }
      if (this.roleFilter !== 'all' && String(user.role || 'engineer').toLowerCase() !== this.roleFilter) {
        return false;
      }
      if (this.olderOnly && !user.hasOutdatedDevice) {
        return false;
      }
      if (q) {
        const deviceHay = user.devices.map(d => `${d.device} ${d.platform} ${d.app_version}`).join(' ');
        const hay = `${user.name || ''} ${user.username || ''} ${user.email || ''} ${user.phone || ''} ${user.role || ''} ${deviceHay}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  getOutdatedUsers() {
    return this.users.filter(u => u.hasOutdatedDevice);
  }

  exportCsv(filteredUsers) {
    if (!filteredUsers.length) {
      this.onToast('No user records match the current filters.', 'warn');
      return;
    }
    const header = [
      'Name', 'Username', 'Email', 'Phone', 'Role', 'Status',
      'Devices Count', 'Platforms', 'Devices',
      'Latest Seen Device', 'Version', 'Version Status', 'Last Seen'
    ];
    const lines = [header.map(csvCell).join(',')];
    filteredUsers.forEach(u => {
      const p = u.primary || {};
      const hasVer = Boolean(p.app_version);
      const verStatus = u.hasOutdatedDevice
        ? (u.primaryIsOutdated ? 'Outdated' : 'Other Device Outdated')
        : (hasVer ? 'Latest' : 'Unreported');
      const devicesSummary = u.devices
        .map(d => `${d.device} (${d.platform}${d.app_version ? ` v${d.app_version}` : ''})`)
        .join('; ');
      lines.push([
        u.name, u.username, u.email, u.phone, u.role, u.status,
        u.deviceCount, u.platforms.join(', '), devicesSummary,
        p.device || '—', p.app_version || '—', verStatus,
        formatRelativeTime(p.last_seen, p.last_seen_iso)
      ].map(csvCell).join(','));
    });
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rosterx-users-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.onToast(`Exported ${filteredUsers.length} user record${filteredUsers.length === 1 ? '' : 's'}.`);
  }

  mount() {
    if (!this.container) return;
    this._mounted = true;
    this.container.innerHTML = `
      <div class="rx-dash-card p-4 sm:p-6 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 class="text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-white">Users</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">Grouped by user — click any row to inspect device history, app versions, and latest 50 activity events.</p>
          </div>
          <span id="rxUsersLatestBadge" class="rx-stat-pill rx-stat-pill--emerald self-start sm:self-auto">Latest: —</span>
        </div>

        <div class="rx-users-toolbar">
          <div class="rx-platform-pills" role="group" aria-label="Filter by platform">
            <button type="button" data-u-plat="all" class="is-active" aria-pressed="true">All platforms</button>
            <button type="button" data-u-plat="android">Android</button>
            <button type="button" data-u-plat="ios">iOS</button>
            <button type="button" data-u-plat="pwa">PWA</button>
            <button type="button" data-u-plat="web">Web</button>
          </div>

          <select id="rxUsersRoleFilter" class="rx-users-select" aria-label="Filter by role">
            <option value="all">All roles</option>
            <option value="admin">Admin</option>
            <option value="manager">Manager</option>
            <option value="engineer">Engineer</option>
          </select>

          <label class="rx-users-check">
            <input id="rxUsersOlderOnly" type="checkbox" />
            <span>Older versions only</span>
          </label>

          <div class="rx-users-search" role="search">
            <i class="ph ph-magnifying-glass" aria-hidden="true"></i>
            <input id="rxUsersSearchInput" type="search" placeholder="Search user, email, device…" aria-label="Search users" autocomplete="off" />
            <button id="rxUsersSearchClear" type="button" class="rx-search-clear hidden" aria-label="Clear search">
              <i class="ph ph-x text-xs" aria-hidden="true"></i>
            </button>
          </div>
        </div>

        <div class="rx-users-actions-bar">
          <button id="rxUsersEmailSelected" type="button" class="rx-btn-neutral-pill hidden">
            <i class="ph ph-envelope-simple" aria-hidden="true"></i>
            <span id="rxUsersEmailSelectedLabel">Email selected</span>
          </button>
          <button id="rxUsersExportBtn" type="button" class="rx-btn-neutral-pill">
            <i class="ph ph-download-simple" aria-hidden="true"></i>
            <span>Export Excel</span>
          </button>
          <button id="rxUsersEmailOutdatedBtn" type="button" class="rx-btn-accent-cta">
            <i class="ph ph-envelope-simple text-base" aria-hidden="true"></i>
            <span id="rxUsersOutdatedLabel">Email outdated users</span>
          </button>
        </div>

        <p id="rxUsersLoadingStatus" class="rx-sr-only" role="status" aria-live="polite"></p>
        <div id="rxUsersTableWrap" class="rx-users-table-wrap" role="region" aria-label="Users and devices table" tabindex="0">
          <table class="rx-users-table">
            <thead>
              <tr>
                <th style="width:40px;"><input id="rxUsersSelectAll" type="checkbox" aria-label="Select all visible users" style="width:15px;height:15px;accent-color:var(--nm-accent);cursor:pointer;" /></th>
                <th>User</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Role</th>
                <th>Latest device</th>
                <th>Version</th>
                <th>Last seen</th>
                <th style="width:48px;"><span class="rx-sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody id="rxUsersTableBody"></tbody>
          </table>
        </div>

        <div class="rx-users-footer">
          <span id="rxUsersCountText">Loading users…</span>
          <span id="rxUsersHintText" class="text-[11px]">Click a user row to view full devices &amp; activity history.</span>
        </div>
      </div>

      <dialog id="rxUserHistoryDialog" class="rx-user-history-dialog" aria-labelledby="rxUserHistoryTitle">
        <div class="rx-uh-shell">
          <header class="rx-uh-header">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h3 id="rxUserHistoryTitle" class="rx-uh-title">User History</h3>
                <span id="rxUserHistoryRole" class="rx-users-role-pill">engineer</span>
                <span id="rxUserHistoryStatus" class="rx-users-status-pill hidden"></span>
              </div>
              <p id="rxUserHistoryMeta" class="rx-uh-meta">—</p>
            </div>
            <button id="rxUserHistoryCloseBtn" type="button" class="rx-uh-close" aria-label="Close user history">
              <i class="ph ph-x" aria-hidden="true"></i>
            </button>
          </header>

          <div class="rx-uh-tabs" role="tablist" aria-label="User history sections">
            <button type="button" id="rxUhTabDevices" role="tab" aria-selected="true" aria-controls="rxUhPanelDevices" data-uh-tab="devices" class="rx-uh-tab is-active">
              <i class="ph ph-devices" aria-hidden="true"></i>
              <span>Devices &amp; Versions</span>
              <span id="rxUhDevicesCount" class="rx-uh-tab-count">0</span>
            </button>
            <button type="button" id="rxUhTabActivity" role="tab" aria-selected="false" aria-controls="rxUhPanelActivity" data-uh-tab="activity" class="rx-uh-tab">
              <i class="ph ph-clock-counter-clockwise" aria-hidden="true"></i>
              <span>Activity &amp; Login History</span>
              <span id="rxUhActivityCount" class="rx-uh-tab-count">—</span>
            </button>
          </div>

          <p id="rxUhLoadingStatus" class="rx-sr-only" role="status" aria-live="polite"></p>
          <div class="rx-uh-body">
            <section id="rxUhPanelDevices" role="tabpanel" aria-labelledby="rxUhTabDevices"></section>
            <section id="rxUhPanelActivity" role="tabpanel" aria-labelledby="rxUhTabActivity" class="hidden"></section>
          </div>

          <footer class="rx-uh-footer">
            <button id="rxUhEmailBtn" type="button" class="rx-btn-accent-cta">
              <i class="ph ph-envelope-simple" aria-hidden="true"></i>
              <span>Email User</span>
            </button>
            <button id="rxUhCloseFooterBtn" type="button" class="rx-btn-neutral-pill">Close</button>
          </footer>
        </div>
      </dialog>
    `;

    // Bind platform pills
    this.container.querySelectorAll('[data-u-plat]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.platform = btn.getAttribute('data-u-plat') || 'all';
        this.container.querySelectorAll('[data-u-plat]').forEach(b => {
          const active = b.getAttribute('data-u-plat') === this.platform;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        this.render();
      });
    });

    this.container.querySelector('#rxUsersRoleFilter')?.addEventListener('change', (e) => {
      this.roleFilter = e.target.value || 'all';
      this.render();
    });

    this.container.querySelector('#rxUsersOlderOnly')?.addEventListener('change', (e) => {
      this.olderOnly = Boolean(e.target.checked);
      this.render();
    });

    const searchInput = this.container.querySelector('#rxUsersSearchInput');
    const clearBtn = this.container.querySelector('#rxUsersSearchClear');
    searchInput?.addEventListener('input', (e) => {
      this.search = String(e.target.value || '');
      clearBtn?.classList.toggle('hidden', !this.search);
      this.render();
    });
    clearBtn?.addEventListener('click', () => {
      this.search = '';
      if (searchInput) searchInput.value = '';
      clearBtn.classList.add('hidden');
      searchInput?.focus();
      this.render();
    });

    this.container.querySelector('#rxUsersSelectAll')?.addEventListener('change', (e) => {
      const checked = Boolean(e.target.checked);
      const visible = this.getFilteredUsers();
      visible.forEach(u => {
        const key = this.getUserKey(u);
        if (checked) this.selectedKeys.add(key);
        else this.selectedKeys.delete(key);
      });
      this.render();
    });

    this.container.querySelector('#rxUsersExportBtn')?.addEventListener('click', () => {
      this.exportCsv(this.getFilteredUsers());
    });

    this.container.querySelector('#rxUsersEmailSelected')?.addEventListener('click', () => {
      const chosen = this.users.filter(u => this.selectedKeys.has(this.getUserKey(u)));
      if (!chosen.length) return;
      this.onEmailUsers(chosen, {
        subject: 'RosterX Team Update',
        message: 'Hi team,\n\nSharing a quick update regarding RosterX.'
      });
    });

    this.container.querySelector('#rxUsersEmailOutdatedBtn')?.addEventListener('click', () => {
      const outdated = this.getOutdatedUsers();
      if (!outdated.length) {
        this.onToast('No users are currently on an older reported app version.', 'info');
        return;
      }
      this.onEmailUsers(outdated, {
        subject: `Please update RosterX to v${this.latestVersion || 'latest'}`,
        message: `Hi team,\n\nPlease update your RosterX app/portal session to the latest version (v${this.latestVersion || 'latest'}) so you have the newest dashboard fixes and reliability updates.\n\nThank you!`
      });
    });

    // Bind history dialog controls
    const dialog = this.container.querySelector('#rxUserHistoryDialog');
    this.container.querySelector('#rxUserHistoryCloseBtn')?.addEventListener('click', () => this.closeHistoryModal());
    this.container.querySelector('#rxUhCloseFooterBtn')?.addEventListener('click', () => this.closeHistoryModal());
    dialog?.addEventListener('click', (e) => {
      if (e.target === dialog) this.closeHistoryModal();
    });
    dialog?.addEventListener('close', () => {
      if (this._lastTriggerEl && typeof this._lastTriggerEl.focus === 'function') {
        this._lastTriggerEl.focus();
      }
      this._lastTriggerEl = null;
    });

    this.container.querySelectorAll('[data-uh-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-uh-tab') || 'devices';
        this.switchHistoryTab(nextTab);
      });
    });

    this.container.querySelector('#rxUhEmailBtn')?.addEventListener('click', () => {
      const u = this._activeModalUser;
      if (!u) return;
      this.closeHistoryModal();
      this.onEmailUsers([u], {
        subject: u.hasOutdatedDevice && this.latestVersion
          ? `Please update RosterX to v${this.latestVersion}`
          : 'RosterX Operations Notice',
        message: u.hasOutdatedDevice && this.latestVersion
          ? `Hi ${u.name || 'team member'},\n\nPlease update your RosterX app/portal session to v${this.latestVersion} for the latest improvements.`
          : `Hi ${u.name || 'team member'},\n\n`
      });
    });

    // Render skeleton immediately before first fetch resolves
    if (!this._hasLoaded) {
      this.renderSkeleton();
    }
  }

  renderSkeleton() {
    const wrap = this.container?.querySelector('#rxUsersTableWrap');
    const tbody = this.container?.querySelector('#rxUsersTableBody');
    const countEl = this.container?.querySelector('#rxUsersCountText');
    if (wrap) setBusy(wrap, true);
    if (tbody) tbody.innerHTML = renderUsersTableSkeleton(6);
    if (countEl) countEl.textContent = 'Loading users…';
    announceLoading('rxUsersLoadingStatus', 'Loading users and device records');
  }

  switchHistoryTab(tab) {
    this._activeModalTab = tab === 'activity' ? 'activity' : 'devices';
    this.container?.querySelectorAll('[data-uh-tab]').forEach(b => {
      const active = b.getAttribute('data-uh-tab') === this._activeModalTab;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const devPanel = this.container?.querySelector('#rxUhPanelDevices');
    const actPanel = this.container?.querySelector('#rxUhPanelActivity');
    if (devPanel) devPanel.classList.toggle('hidden', this._activeModalTab !== 'devices');
    if (actPanel) actPanel.classList.toggle('hidden', this._activeModalTab !== 'activity');
    if (this._activeModalTab === 'devices' && devPanel) triggerReveal(devPanel);
    if (this._activeModalTab === 'activity' && actPanel) triggerReveal(actPanel);
  }

  renderModalDevices(devices, latestVersion) {
    const panel = this.container?.querySelector('#rxUhPanelDevices');
    const countBadge = this.container?.querySelector('#rxUhDevicesCount');
    if (countBadge) countBadge.textContent = String(devices.length);
    if (!panel) return;
    if (!devices.length) {
      panel.innerHTML = `<div class="rx-uh-empty">No device telemetry recorded for this user yet.</div>`;
      return;
    }
    panel.innerHTML = `
      <div class="rx-uh-list">
        ${devices.map((d, idx) => {
          const hasVer = Boolean(d.app_version);
          const isOld = hasVer && isVersionOlder(d.app_version, latestVersion);
          const badgeHtml = hasVer
            ? `<span class="font-mono font-bold text-xs">${escapeHtml(d.app_version)}</span><span class="rx-users-version-badge ${isOld ? 'rx-users-version-badge--outdated' : 'rx-users-version-badge--latest'}">${isOld ? 'Outdated' : 'Latest'}</span>`
            : `<span class="text-slate-400 font-mono text-xs">Unreported</span>`;
          const plat = String(d.platform || 'Web');
          const icon = plat.toLowerCase() === 'android'
            ? 'ph-android-logo'
            : plat.toLowerCase() === 'ios'
              ? 'ph-apple-logo'
              : plat.toLowerCase() === 'pwa'
                ? 'ph-device-mobile'
                : 'ph-globe';
          return `
            <article class="rx-uh-device-card" style="--i:${Math.min(idx, 8)}">
              <span class="rx-uh-device-icon" aria-hidden="true"><i class="ph ${icon}"></i></span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <strong class="text-sm font-bold text-slate-900 dark:text-white">${escapeHtml(d.device || 'Unknown Device')}</strong>
                  <span class="rx-uh-plat-tag">${escapeHtml(plat)}</span>
                  ${idx === 0 ? '<span class="rx-uh-latest-tag">Most recent</span>' : ''}
                </div>
                <div class="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1">
                  ${escapeHtml(formatRelativeTime(d.last_seen, d.last_seen_iso))} · ${escapeHtml(formatIstTimestamp(d.last_seen, d.last_seen_ist, d.last_seen_iso))}
                </div>
              </div>
              <div class="flex items-center shrink-0">${badgeHtml}</div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  renderModalActivity(history) {
    const panel = this.container?.querySelector('#rxUhPanelActivity');
    const countBadge = this.container?.querySelector('#rxUhActivityCount');
    if (countBadge) countBadge.textContent = String(history.length);
    if (!panel) return;
    if (!history.length) {
      panel.innerHTML = `<div class="rx-uh-empty">No recent activity or login events found for this user.</div>`;
      return;
    }
    panel.innerHTML = `
      <ol class="rx-uh-timeline">
        ${history.map((ev, idx) => {
          const actionText = formatActionLabel(ev.action);
          const detailsText = formatDetailsSummary(ev.details);
          const subMeta = [ev.platform, ev.device].filter(Boolean).join(' · ');
          const lowerAct = String(ev.action || '').toLowerCase();
          const icon = lowerAct.includes('login') || lowerAct.includes('auth')
            ? 'ph-sign-in'
            : lowerAct.includes('swap')
              ? 'ph-arrows-left-right'
              : lowerAct.includes('leave')
                ? 'ph-calendar-x'
                : lowerAct.includes('broadcast') || lowerAct.includes('notify')
                  ? 'ph-megaphone'
                  : 'ph-activity';
          return `
            <li class="rx-uh-event" style="--i:${Math.min(idx, 8)}">
              <span class="rx-uh-event-icon" aria-hidden="true"><i class="ph ${icon}"></i></span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                  <strong class="text-[13px] font-bold text-slate-900 dark:text-white">${escapeHtml(actionText)}</strong>
                  <time class="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">${escapeHtml(formatIstTimestamp(ev.timestamp, ev.ist_time, ev.datetime))}</time>
                </div>
                ${subMeta ? `<div class="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">${escapeHtml(subMeta)}</div>` : ''}
                ${detailsText ? `<div class="text-[11.5px] text-slate-600 dark:text-slate-300 mt-0.5">${escapeHtml(detailsText)}</div>` : ''}
              </div>
            </li>
          `;
        }).join('')}
      </ol>
    `;
  }

  async openHistoryModal(user, triggerEl = null) {
    const dialog = this.container?.querySelector('#rxUserHistoryDialog');
    if (!dialog || !user) return;
    this._activeModalUser = user;
    this._lastTriggerEl = triggerEl || document.activeElement;
    const reqId = ++this._historyReqSeq;

    const titleEl = this.container.querySelector('#rxUserHistoryTitle');
    const roleEl = this.container.querySelector('#rxUserHistoryRole');
    const statusEl = this.container.querySelector('#rxUserHistoryStatus');
    const metaEl = this.container.querySelector('#rxUserHistoryMeta');
    const actCountEl = this.container.querySelector('#rxUhActivityCount');
    const actPanel = this.container.querySelector('#rxUhPanelActivity');

    if (titleEl) titleEl.textContent = user.name || user.username || 'User';
    if (roleEl) {
      roleEl.textContent = user.role || 'engineer';
      roleEl.className = `rx-users-role-pill ${user.role === 'admin' ? 'rx-users-role-pill--admin' : user.role === 'manager' ? 'rx-users-role-pill--manager' : ''}`;
    }
    if (statusEl) {
      const inactive = user.status && String(user.status).toLowerCase() !== 'active';
      statusEl.classList.toggle('hidden', !inactive);
      if (inactive) statusEl.textContent = user.status;
    }
    if (metaEl) {
      metaEl.textContent = [user.username ? `@${user.username}` : '', user.email, user.phone].filter(Boolean).join(' · ') || 'No contact metadata';
    }

    // Populate Devices tab immediately from grouped telemetry
    this.renderModalDevices(user.devices || [], this.latestVersion);
    this.switchHistoryTab('devices');

    // Show skeleton shimmer in Activity tab while fetching latest 50 audit events
    if (actCountEl) actCountEl.textContent = '…';
    if (actPanel) {
      setBusy(actPanel, true);
      actPanel.innerHTML = renderHistoryTimelineSkeleton(5);
    }
    announceLoading('rxUhLoadingStatus', `Loading history for ${user.name || user.username}`);

    if (!dialog.open) {
      dialog.showModal();
    }

    if (this.onFetchUserHistory && user.username) {
      try {
        const res = await this.onFetchUserHistory(user.username);
        if (reqId !== this._historyReqSeq) return;
        if (res) {
          const latestVer = res.latest_version || this.latestVersion;
          if (Array.isArray(res.devices) && res.devices.length) {
            this.renderModalDevices(res.devices, latestVer);
          }
          this.renderModalActivity(Array.isArray(res.audit_history) ? res.audit_history : []);
          announceLoading('rxUhLoadingStatus', `Loaded history for ${user.name || user.username}`);
        } else if (actPanel) {
          if (actCountEl) actCountEl.textContent = '0';
          actPanel.innerHTML = `<div class="rx-uh-empty">Could not load activity history from the server. Please try again.</div>`;
        }
      } catch {
        if (reqId !== this._historyReqSeq) return;
        if (actCountEl) actCountEl.textContent = '0';
        if (actPanel) {
          actPanel.innerHTML = `<div class="rx-uh-empty">Could not load activity history from the server. Please try again.</div>`;
        }
      } finally {
        if (actPanel && reqId === this._historyReqSeq) setBusy(actPanel, false);
      }
    } else if (actPanel) {
      setBusy(actPanel, false);
      if (actCountEl) actCountEl.textContent = '0';
      actPanel.innerHTML = `<div class="rx-uh-empty">Activity history endpoint is not connected.</div>`;
    }
  }

  closeHistoryModal() {
    const dialog = this.container?.querySelector('#rxUserHistoryDialog');
    if (dialog && dialog.open) dialog.close();
  }

  render({ reveal = false } = {}) {
    if (!this.container || !this._mounted) return;
    if (!this._hasLoaded) {
      this.renderSkeleton();
      return;
    }

    const wrap = this.container.querySelector('#rxUsersTableWrap');
    if (wrap) setBusy(wrap, false);

    const latestBadge = this.container.querySelector('#rxUsersLatestBadge');
    if (latestBadge) latestBadge.textContent = this.latestVersion ? `Latest: v${this.latestVersion}` : 'Latest: —';

    const outdatedCount = this.getOutdatedUsers().length;
    const outdatedLabel = this.container.querySelector('#rxUsersOutdatedLabel');
    if (outdatedLabel) {
      outdatedLabel.textContent = outdatedCount > 0 ? `Email outdated users (${outdatedCount})` : 'Email outdated users';
    }

    const filtered = this.getFilteredUsers();
    const tbody = this.container.querySelector('#rxUsersTableBody');
    const countEl = this.container.querySelector('#rxUsersCountText');
    const selectAll = this.container.querySelector('#rxUsersSelectAll');
    const selectedBtn = this.container.querySelector('#rxUsersEmailSelected');
    const selectedLabel = this.container.querySelector('#rxUsersEmailSelectedLabel');

    const selectedVisibleCount = this.users.filter(u => this.selectedKeys.has(this.getUserKey(u))).length;
    if (selectedBtn && selectedLabel) {
      selectedBtn.classList.toggle('hidden', selectedVisibleCount === 0);
      selectedLabel.textContent = `Email selected (${selectedVisibleCount})`;
    }

    if (selectAll) {
      selectAll.checked = filtered.length > 0 && filtered.every(u => this.selectedKeys.has(this.getUserKey(u)));
    }

    if (countEl) {
      const totalDevices = this.rawRows.length;
      countEl.textContent = filtered.length > 0
        ? `Showing ${filtered.length} of ${this.users.length} user${this.users.length === 1 ? '' : 's'} (${totalDevices} device record${totalDevices === 1 ? '' : 's'})`
        : `Showing 0 of ${this.users.length} user${this.users.length === 1 ? '' : 's'}`;
    }

    if (!tbody) return;
    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9" style="text-align:center;padding:30px 14px;color:var(--nm-text-muted);font-size:12.5px;">
            No users match the active filters.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = '';
    filtered.forEach((user, idx) => {
      const key = this.getUserKey(user);
      const checked = this.selectedKeys.has(key);
      const p = user.primary || {};
      const role = String(user.role || 'engineer').toLowerCase();
      const roleClass = role === 'admin'
        ? 'rx-users-role-pill--admin'
        : role === 'manager'
          ? 'rx-users-role-pill--manager'
          : '';
      const hasVer = Boolean(p.app_version);
      const isOld = user.primaryIsOutdated;
      let verHtml = hasVer
        ? `<strong class="font-mono">${escapeHtml(p.app_version)}</strong><span class="rx-users-version-badge ${isOld ? 'rx-users-version-badge--outdated' : 'rx-users-version-badge--latest'}">${isOld ? 'Outdated' : 'Latest'}</span>`
        : `<span class="text-slate-400 font-mono text-xs">—</span>`;
      if (!isOld && user.otherOutdatedCount > 0) {
        verHtml += `<span class="rx-users-version-badge rx-users-version-badge--outdated" title="${user.otherOutdatedCount} other device(s) on older version">Other outdated</span>`;
      }

      const extraDevices = Math.max(0, user.deviceCount - 1);
      const extraBadge = extraDevices > 0
        ? `<span class="rx-users-dev-count-pill">+${extraDevices} device${extraDevices === 1 ? '' : 's'}</span>`
        : '';

      const tr = document.createElement('tr');
      tr.className = 'rx-users-row-clickable';
      if (reveal) {
        tr.style.setProperty('--i', String(Math.min(idx, 8)));
        tr.classList.add('rx-reveal');
      }
      tr.innerHTML = `
        <td class="rx-users-cell-check"><input type="checkbox" ${checked ? 'checked' : ''} aria-label="Select ${escapeHtml(user.name || user.username)}" style="width:15px;height:15px;accent-color:var(--nm-accent);cursor:pointer;" /></td>
        <td>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" class="rx-users-name-btn" aria-label="View history for ${escapeHtml(user.name || user.username)}">
              ${escapeHtml(user.name || user.username || 'User')}
            </button>
            ${extraBadge}
          </div>
          ${user.status && String(user.status).toLowerCase() !== 'active' ? `<div class="text-[10.5px] text-rose-500 font-semibold">${escapeHtml(user.status)}</div>` : ''}
        </td>
        <td class="text-slate-600 dark:text-slate-300 font-mono text-[12px]">${escapeHtml(user.email || '—')}</td>
        <td class="text-slate-600 dark:text-slate-300 font-mono text-[12px] whitespace-nowrap">${escapeHtml(user.phone || '—')}</td>
        <td><span class="rx-users-role-pill ${roleClass}">${escapeHtml(role)}</span></td>
        <td>
          <div class="font-semibold text-slate-800 dark:text-slate-100 leading-tight">${escapeHtml(p.device || '—')}</div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400">${escapeHtml(p.platform || 'Web')}${extraDevices > 0 ? ` · ${user.deviceCount} total` : ''}</div>
        </td>
        <td class="whitespace-nowrap">${verHtml}</td>
        <td class="text-slate-500 dark:text-slate-400 text-[12px] whitespace-nowrap">${escapeHtml(formatRelativeTime(p.last_seen, p.last_seen_iso))}</td>
        <td style="text-align:right;">
          <button type="button" class="rx-users-mail-btn" title="Email ${escapeHtml(user.name || user.username)} via Broadcast Console" aria-label="Email ${escapeHtml(user.name || user.username)}">
            <i class="ph ph-envelope-simple" aria-hidden="true"></i>
          </button>
        </td>
      `;

      const nameBtn = tr.querySelector('.rx-users-name-btn');
      nameBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openHistoryModal(user, nameBtn);
      });

      tr.addEventListener('click', (e) => {
        if (e.target.closest('input[type="checkbox"], .rx-users-mail-btn, .rx-users-cell-check')) return;
        this.openHistoryModal(user, nameBtn || tr);
      });

      tr.querySelector('input[type="checkbox"]')?.addEventListener('change', (e) => {
        e.stopPropagation();
        if (e.target.checked) this.selectedKeys.add(key);
        else this.selectedKeys.delete(key);
        this.render();
      });

      tr.querySelector('.rx-users-mail-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onEmailUsers([user], {
          subject: user.hasOutdatedDevice && this.latestVersion
            ? `Please update RosterX to v${this.latestVersion}`
            : 'RosterX Operations Notice',
          message: user.hasOutdatedDevice && this.latestVersion
            ? `Hi ${user.name || 'team member'},\n\nPlease update RosterX on ${p.device || 'your device'} to v${this.latestVersion} for the latest improvements.`
            : `Hi ${user.name || 'team member'},\n\n`
        });
      });

      tbody.appendChild(tr);
    });

    announceLoading('rxUsersLoadingStatus', `Loaded ${filtered.length} user${filtered.length === 1 ? '' : 's'}`);
  }
}
