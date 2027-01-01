/**
 * RosterX — Dedicated Users & Devices Panel Controller
 *
 * Pure vanilla ES module rendering real contact, role, platform (Android / iOS / PWA / Web),
 * device model, app version, and relative last-seen telemetry from /api/telemetry/users.
 * Supports platform pills, role filter, older-versions-only toggle, live search,
 * CSV/Excel download, row selection, and 1-click Broadcast Console email prefill.
 */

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

function csvCell(val) {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export class UsersPanelController {
  constructor({ container, onEmailUsers, onToast }) {
    this.container = container;
    this.onEmailUsers = onEmailUsers || (() => {});
    this.onToast = onToast || (() => {});
    this.rows = [];
    this.latestVersion = '';
    this.platform = 'all';
    this.roleFilter = 'all';
    this.olderOnly = false;
    this.search = '';
    this.selectedKeys = new Set();
    this._mounted = false;
  }

  getRowKey(row, idx = 0) {
    return `${row.username || row.name || 'user'}::${row.platform || 'Web'}::${row.device || idx}`;
  }

  setData({ usersDevices = [], latestVersion = '' } = {}) {
    this.rows = Array.isArray(usersDevices) ? usersDevices : [];
    this.latestVersion = String(latestVersion || '').trim();
    if (!this._mounted) this.mount();
    this.render();
  }

  getFilteredRows() {
    const q = this.search.trim().toLowerCase();
    return this.rows.filter(row => {
      if (this.platform !== 'all' && String(row.platform || 'Web').toLowerCase() !== this.platform) {
        return false;
      }
      if (this.roleFilter !== 'all' && String(row.role || 'engineer').toLowerCase() !== this.roleFilter) {
        return false;
      }
      if (this.olderOnly && !isVersionOlder(row.app_version, this.latestVersion)) {
        return false;
      }
      if (q) {
        const hay = `${row.name || ''} ${row.username || ''} ${row.email || ''} ${row.phone || ''} ${row.role || ''} ${row.device || ''} ${row.platform || ''} ${row.app_version || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  getOutdatedRows() {
    const seen = new Set();
    const out = [];
    this.rows.forEach(r => {
      if (!isVersionOlder(r.app_version, this.latestVersion)) return;
      const k = String(r.username || r.email || r.name || '').toLowerCase();
      if (!k || seen.has(k)) return;
      seen.add(k);
      out.push(r);
    });
    return out;
  }

  exportCsv(filteredRows) {
    if (!filteredRows.length) {
      this.onToast('No user records match the current filters.', 'warn');
      return;
    }
    const header = ['Name', 'Username', 'Email', 'Phone', 'Role', 'Status', 'Platform', 'Device', 'Version', 'Version Status', 'Last Seen'];
    const lines = [header.map(csvCell).join(',')];
    filteredRows.forEach(r => {
      const hasVer = Boolean(r.app_version);
      const verStatus = !hasVer ? 'Unreported' : (isVersionOlder(r.app_version, this.latestVersion) ? 'Outdated' : 'Latest');
      lines.push([
        r.name, r.username, r.email, r.phone, r.role, r.status,
        r.platform, r.device, r.app_version || '—', verStatus,
        formatRelativeTime(r.last_seen, r.last_seen_iso)
      ].map(csvCell).join(','));
    });
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rosterx-users-devices-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.onToast(`Exported ${filteredRows.length} user record${filteredRows.length === 1 ? '' : 's'}.`);
  }

  mount() {
    if (!this.container) return;
    this._mounted = true;
    this.container.innerHTML = `
      <div class="rx-dash-card p-4 sm:p-6 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 class="text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-white">Users</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">Everyone behind the numbers above, with contact details, device info, and app version status.</p>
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

        <div class="rx-users-table-wrap" role="region" aria-label="Users and devices table" tabindex="0">
          <table class="rx-users-table">
            <thead>
              <tr>
                <th style="width:40px;"><input id="rxUsersSelectAll" type="checkbox" aria-label="Select all visible users" style="width:15px;height:15px;accent-color:var(--nm-accent);cursor:pointer;" /></th>
                <th>User</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Role</th>
                <th>Device</th>
                <th>Version</th>
                <th>Last seen</th>
                <th style="width:48px;"><span class="rx-sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody id="rxUsersTableBody"></tbody>
          </table>
        </div>

        <div class="rx-users-footer">
          <span id="rxUsersCountText">Showing 0 records</span>
          <span id="rxUsersHintText" class="text-[11px]">Versions populate automatically after each client sign-in or heartbeat.</span>
        </div>
      </div>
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
      const visible = this.getFilteredRows();
      visible.forEach((r, i) => {
        const key = this.getRowKey(r, i);
        if (checked) this.selectedKeys.add(key);
        else this.selectedKeys.delete(key);
      });
      this.render();
    });

    this.container.querySelector('#rxUsersExportBtn')?.addEventListener('click', () => {
      this.exportCsv(this.getFilteredRows());
    });

    this.container.querySelector('#rxUsersEmailSelected')?.addEventListener('click', () => {
      const chosen = this.rows.filter((r, i) => this.selectedKeys.has(this.getRowKey(r, i)));
      if (!chosen.length) return;
      this.onEmailUsers(chosen, {
        subject: 'RosterX Team Update',
        message: 'Hi team,\n\nSharing a quick update regarding RosterX.'
      });
    });

    this.container.querySelector('#rxUsersEmailOutdatedBtn')?.addEventListener('click', () => {
      const outdated = this.getOutdatedRows();
      if (!outdated.length) {
        this.onToast('No users are currently on an older reported app version.', 'info');
        return;
      }
      this.onEmailUsers(outdated, {
        subject: `Please update RosterX to v${this.latestVersion || 'latest'}`,
        message: `Hi team,\n\nPlease update your RosterX app/portal session to the latest version (v${this.latestVersion || 'latest'}) so you have the newest dashboard fixes and reliability updates.\n\nThank you!`
      });
    });
  }

  render() {
    if (!this.container || !this._mounted) return;
    const latestBadge = this.container.querySelector('#rxUsersLatestBadge');
    if (latestBadge) latestBadge.textContent = this.latestVersion ? `Latest: v${this.latestVersion}` : 'Latest: —';

    const outdatedCount = this.getOutdatedRows().length;
    const outdatedLabel = this.container.querySelector('#rxUsersOutdatedLabel');
    if (outdatedLabel) {
      outdatedLabel.textContent = outdatedCount > 0 ? `Email outdated users (${outdatedCount})` : 'Email outdated users';
    }

    const filtered = this.getFilteredRows();
    const tbody = this.container.querySelector('#rxUsersTableBody');
    const countEl = this.container.querySelector('#rxUsersCountText');
    const selectAll = this.container.querySelector('#rxUsersSelectAll');
    const selectedBtn = this.container.querySelector('#rxUsersEmailSelected');
    const selectedLabel = this.container.querySelector('#rxUsersEmailSelectedLabel');

    const selectedVisibleCount = this.rows.filter((r, i) => this.selectedKeys.has(this.getRowKey(r, i))).length;
    if (selectedBtn && selectedLabel) {
      selectedBtn.classList.toggle('hidden', selectedVisibleCount === 0);
      selectedLabel.textContent = `Email selected (${selectedVisibleCount})`;
    }

    if (selectAll) {
      selectAll.checked = filtered.length > 0 && filtered.every((r, i) => this.selectedKeys.has(this.getRowKey(r, i)));
    }

    if (countEl) {
      countEl.textContent = filtered.length > 0
        ? `Showing 1–${filtered.length} of ${this.rows.length} record${this.rows.length === 1 ? '' : 's'}`
        : `Showing 0 of ${this.rows.length} record${this.rows.length === 1 ? '' : 's'}`;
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
    filtered.forEach((row, idx) => {
      const key = this.getRowKey(row, idx);
      const checked = this.selectedKeys.has(key);
      const role = String(row.role || 'engineer').toLowerCase();
      const roleClass = role === 'admin'
        ? 'rx-users-role-pill--admin'
        : role === 'manager'
          ? 'rx-users-role-pill--manager'
          : '';
      const hasVer = Boolean(row.app_version);
      const isOld = hasVer && isVersionOlder(row.app_version, this.latestVersion);
      const verHtml = hasVer
        ? `<strong class="font-mono">${escapeHtml(row.app_version)}</strong><span class="rx-users-version-badge ${isOld ? 'rx-users-version-badge--outdated' : 'rx-users-version-badge--latest'}">${isOld ? 'Outdated' : 'Latest'}</span>`
        : `<span class="text-slate-400 font-mono text-xs">—</span>`;

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><input type="checkbox" ${checked ? 'checked' : ''} aria-label="Select ${escapeHtml(row.name || row.username)}" style="width:15px;height:15px;accent-color:var(--nm-accent);cursor:pointer;" /></td>
        <td>
          <div class="font-bold text-slate-900 dark:text-white leading-tight">${escapeHtml(row.name || row.username || 'User')}</div>
          ${row.status && String(row.status).toLowerCase() !== 'active' ? `<div class="text-[10.5px] text-rose-500 font-semibold">${escapeHtml(row.status)}</div>` : ''}
        </td>
        <td class="text-slate-600 dark:text-slate-300 font-mono text-[12px]">${escapeHtml(row.email || '—')}</td>
        <td class="text-slate-600 dark:text-slate-300 font-mono text-[12px] whitespace-nowrap">${escapeHtml(row.phone || '—')}</td>
        <td><span class="rx-users-role-pill ${roleClass}">${escapeHtml(role)}</span></td>
        <td>
          <div class="font-semibold text-slate-800 dark:text-slate-100 leading-tight">${escapeHtml(row.device || '—')}</div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400">${escapeHtml(row.platform || 'Web')}</div>
        </td>
        <td class="whitespace-nowrap">${verHtml}</td>
        <td class="text-slate-500 dark:text-slate-400 text-[12px] whitespace-nowrap">${escapeHtml(formatRelativeTime(row.last_seen, row.last_seen_iso))}</td>
        <td style="text-align:right;">
          <button type="button" class="rx-users-mail-btn" title="Email ${escapeHtml(row.name || row.username)} via Broadcast Console" aria-label="Email ${escapeHtml(row.name || row.username)}">
            <i class="ph ph-envelope-simple" aria-hidden="true"></i>
          </button>
        </td>
      `;

      tr.querySelector('input[type="checkbox"]')?.addEventListener('change', (e) => {
        if (e.target.checked) this.selectedKeys.add(key);
        else this.selectedKeys.delete(key);
        this.render();
      });

      tr.querySelector('.rx-users-mail-btn')?.addEventListener('click', () => {
        this.onEmailUsers([row], {
          subject: isOld && this.latestVersion
            ? `Please update RosterX to v${this.latestVersion}`
            : 'RosterX Operations Notice',
          message: isOld && this.latestVersion
            ? `Hi ${row.name || 'team member'},\n\nPlease update RosterX on ${row.device || 'your device'} to v${this.latestVersion} for the latest improvements.`
            : `Hi ${row.name || 'team member'},\n\n`
        });
      });

      tbody.appendChild(tr);
    });
  }
}
