/**
 * RosterX Web UI v2 — Operations Dashboard Tab
 * Renders: 5-KPI Strip, Hero Spline Trend Chart (Day/Week/Month/Year),
 * Secondary Shift Distribution Matrix + Export Tile, Live Coverage Radar,
 * Rule Compliance stream, and Operational Audit stream.
 */

import { apiGet } from './api.js';
import { getIstNow, monthLabel } from './dateUtils.js';
import {
  animateCounter,
  announceStatus,
  emptyStateHtml,
  escapeHtml,
  formatIstTimestamp,
  kpiRingSvg,
  openModal,
  shiftBadgeHtml,
  skeletonRowsHtml
} from './ui.js';
import { buildShiftDistribution, buildTrendSeries, computeComplianceAudit } from './dataHelpers.js';
import { renderShiftDistributionBars, renderTrendChart } from './charts.js';

export class DashboardTab {
  constructor(app) {
    this.app = app;
    this.trendRange = 'month';
    this.el = null;
  }

  mount(container) {
    this.el = container;
    this.el.innerHTML = `
      <p id="radarLoadingStatus" class="rx-sr-only" role="status" aria-live="polite"></p>
      <p id="auditStreamLoadingStatus" class="rx-sr-only" role="status" aria-live="polite"></p>

      <!-- Today's Celebrations Banner (real /api/celebrations/today) -->
      <div id="dashCelebrationsBanner" class="hidden"></div>

      <!-- Operational Rule Policy Strip -->
      <div class="flex items-center gap-2 flex-wrap">
        <span class="rx-pill is-indigo"><i class="ph ph-moon"></i> Night Cap: 1/night</span>
        <span class="rx-pill is-emerald"><i class="ph ph-arrows-left-right"></i> Swap-First Policy</span>
        <span class="rx-pill is-sky"><i class="ph ph-shield-check"></i> 48h Post-Night Rest</span>
        <button type="button" class="rx-btn rx-btn-outline rx-btn-sm" id="btnDashFullAuditModal" style="margin-left:auto;height:28px;">
          <i class="ph ph-list-checks"></i> Full Audit Details
        </button>
      </div>

      <!-- 5-Column KPI Summary Strip (Reference Signature) -->
      <section class="rx-kpi-grid rx-reveal" style="--i:0;" aria-label="Key operations metrics">
        <button type="button" class="rx-kpi-card rx-spotlight rx-pressable" data-jump-tab="team">
          <span class="rx-icon-tile is-indigo"><i class="ph ph-users-three" aria-hidden="true"></i></span>
          <div class="rx-kpi-body">
            <div class="rx-kpi-label">Total Team</div>
            <div class="rx-kpi-value-row">
              <span class="rx-kpi-value is-indigo" id="kpiTotalTeam">—</span>
            </div>
            <div class="rx-kpi-sub" id="kpiTotalTeamSub">Loading roster…</div>
          </div>
          <i class="ph ph-arrow-up-right rx-kpi-arrow" aria-hidden="true"></i>
        </button>

        <button type="button" class="rx-kpi-card rx-spotlight rx-pressable" data-jump-tab="matrix">
          <span class="rx-icon-tile is-amber"><i class="ph ph-activity" aria-hidden="true"></i></span>
          <div class="rx-kpi-body">
            <div class="rx-kpi-label">Active On-Duty</div>
            <div class="rx-kpi-value-row">
              <span class="rx-kpi-value is-amber" id="kpiOnDuty">—</span>
              <span class="rx-kpi-pct" id="kpiOnDutyPct"></span>
            </div>
            <div class="rx-kpi-sub" id="kpiOnDutySub">Today IST</div>
          </div>
          <i class="ph ph-arrow-up-right rx-kpi-arrow" aria-hidden="true"></i>
        </button>

        <div class="rx-kpi-card rx-spotlight">
          <span class="rx-icon-tile is-emerald"><i class="ph ph-seal-check" aria-hidden="true"></i></span>
          <div class="rx-kpi-body">
            <div class="rx-kpi-label">Rule Compliance</div>
            <div class="rx-kpi-value-row">
              <span class="rx-kpi-value is-emerald" id="kpiCompliance">—</span>
            </div>
            <div class="rx-kpi-sub" id="kpiComplianceSub">Fatigue &amp; caps</div>
          </div>
          <div id="kpiComplianceRing">${kpiRingSvg(null)}</div>
        </div>

        <button type="button" class="rx-kpi-card rx-spotlight rx-pressable" data-jump-more="leaves">
          <span class="rx-icon-tile is-sky"><i class="ph ph-arrows-left-right" aria-hidden="true"></i></span>
          <div class="rx-kpi-body">
            <div class="rx-kpi-label">Pending Requests</div>
            <div class="rx-kpi-value-row">
              <span class="rx-kpi-value is-sky" id="kpiPending">—</span>
            </div>
            <div class="rx-kpi-sub" id="kpiPendingSub">Swaps &amp; leaves</div>
          </div>
          <i class="ph ph-arrow-up-right rx-kpi-arrow" aria-hidden="true"></i>
        </button>

        <button type="button" class="rx-kpi-card rx-spotlight rx-pressable" data-jump-tab="matrix">
          <span class="rx-icon-tile is-rose"><i class="ph ph-warning-circle" aria-hidden="true"></i></span>
          <div class="rx-kpi-body">
            <div class="rx-kpi-label">Night / Alerts</div>
            <div class="rx-kpi-value-row">
              <span class="rx-kpi-value is-rose" id="kpiAlerts">—</span>
            </div>
            <div class="rx-kpi-sub" id="kpiAlertsSub">Violations &amp; NS</div>
          </div>
          <i class="ph ph-arrow-up-right rx-kpi-arrow" aria-hidden="true"></i>
        </button>
      </section>

      <!-- Hero Spline Trend Chart Card -->
      <section class="rx-card rx-reveal" style="--i:1;" aria-label="Coverage and swap trend">
        <div class="rx-chart-head">
          <div class="flex items-start gap-3 flex-wrap min-w-0">
            <span class="rx-icon-tile is-indigo"><i class="ph ph-trend-up" aria-hidden="true"></i></span>
            <div class="min-w-0">
              <div class="flex items-center flex-wrap gap-2">
                <h2 class="rx-card-title">Shift Coverage &amp; Swap Trend</h2>
                <span class="rx-pill is-indigo" id="chartPillDays">— Days</span>
                <span class="rx-pill is-emerald" id="chartPillSwaps">— Swaps/Leaves</span>
                <span class="rx-pill is-neutral" id="chartPillPeriod">—</span>
              </div>
              <p class="rx-card-subtitle">Live on-duty headcount vs. swaps &amp; leave entries computed strictly from loaded records (IST)</p>
            </div>
          </div>
          <div class="rx-segmented" role="group" aria-label="Trend timeframe">
            ${['day', 'week', 'month', 'year'].map((r) => `
              <button type="button" class="rx-seg-btn ${this.trendRange === r ? 'is-active' : ''}" data-trend-range="${r}">
                ${r[0].toUpperCase() + r.slice(1)}
              </button>
            `).join('')}
          </div>
        </div>
        <div id="rxTrendChartBox" class="rx-chart-canvas-wrap" aria-busy="true">
          ${skeletonRowsHtml(5)}
        </div>
      </section>

      <!-- Secondary Bento Row: Shift Distribution + Export Summary -->
      <section class="rx-bento-2 rx-reveal" style="--i:2;">
        <div class="rx-card">
          <div class="rx-card-header">
            <div>
              <h2 class="rx-card-title">Shift Distribution Matrix</h2>
              <p class="rx-card-subtitle">Breakdown of live assignments across shift groups</p>
            </div>
            <span class="rx-icon-tile is-indigo"><i class="ph ph-chart-bar-horizontal" aria-hidden="true"></i></span>
          </div>
          <div id="rxDistributionBox" aria-busy="true">${skeletonRowsHtml(4)}</div>
        </div>

        <div class="rx-card flex flex-col gap-3">
          <div class="rx-card-header" style="margin-bottom:4px;">
            <div>
              <h2 class="rx-card-title">Roster Export &amp; Summary</h2>
              <p class="rx-card-subtitle" id="dashExportPeriodLabel">Current active month</p>
            </div>
            <span class="rx-pill is-indigo" id="dashExportCountPill">— Rows</span>
          </div>
          <button type="button" class="rx-action-tile rx-pressable" id="btnDashExportXlsx">
            <span class="rx-icon-tile is-sky"><i class="ph ph-file-xls" aria-hidden="true"></i></span>
            <div class="flex-1 min-w-0">
              <div class="rx-action-tile-title">Export Roster to XLSX</div>
              <div class="rx-action-tile-sub">Downloads formatted monthly spreadsheet</div>
            </div>
            <i class="ph ph-download-simple" style="font-size:1.1rem;" aria-hidden="true"></i>
          </button>
          <button type="button" class="rx-action-tile rx-pressable" id="btnDashOpenLeaves" style="background:var(--rx-primary-soft);border-color:var(--rx-primary-soft-border);color:var(--rx-primary-text);">
            <span class="rx-icon-tile is-indigo"><i class="ph ph-calendar-check" aria-hidden="true"></i></span>
            <div class="flex-1 min-w-0">
              <div class="rx-action-tile-title">Review Leave Requests</div>
              <div class="rx-action-tile-sub" id="dashLeaveTileSub" style="color:var(--rx-primary-text);">Checking pending queue…</div>
            </div>
            <i class="ph ph-arrow-right" style="font-size:1.05rem;" aria-hidden="true"></i>
          </button>
        </div>
      </section>

      <!-- Today's Shift Coverage Radar -->
      <section class="rx-card rx-reveal" style="--i:3;" aria-label="Today's Shift Coverage Radar">
        <div class="rx-card-header">
          <div class="flex items-center gap-3">
            <span class="rx-icon-tile is-emerald"><i class="ph ph-broadcast" aria-hidden="true"></i></span>
            <div>
              <h2 class="rx-card-title">Today's Shift Coverage Radar</h2>
              <p class="rx-card-subtitle" id="radarDateLabel">IST — syncing…</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" class="rx-btn rx-btn-outline rx-btn-sm rx-pressable" id="btnDashTriggerAudit">
              <i class="ph ph-shield-check" aria-hidden="true"></i> Run Audit
            </button>
          </div>
        </div>
        <div class="rx-bento-4">
          <div class="rx-radar-bucket">
            <div class="rx-radar-head"><span>Morning (FS/FG/G)</span><span class="rx-pill is-emerald" id="radarMorningCount">—</span></div>
            <div id="radarMorningEngineers" class="flex flex-col gap-2" aria-busy="true">${skeletonRowsHtml(2)}</div>
          </div>
          <div class="rx-radar-bucket">
            <div class="rx-radar-head"><span>Afternoon (SG/SS)</span><span class="rx-pill is-amber" id="radarAfternoonCount">—</span></div>
            <div id="radarAfternoonEngineers" class="flex flex-col gap-2" aria-busy="true">${skeletonRowsHtml(2)}</div>
          </div>
          <div class="rx-radar-bucket">
            <div class="rx-radar-head"><span>Night (NS)</span><span class="rx-pill is-indigo" id="radarNightCount">—</span></div>
            <div id="radarNightEngineers" class="flex flex-col gap-2" aria-busy="true">${skeletonRowsHtml(1)}</div>
          </div>
          <div class="rx-radar-bucket">
            <div class="rx-radar-head"><span>Off / Leave / Swap</span><span class="rx-pill is-neutral" id="radarNoDutyCount">—</span></div>
            <div id="radarNoDutyEngineers" class="flex flex-col gap-2" aria-busy="true">${skeletonRowsHtml(2)}</div>
          </div>
        </div>
      </section>

      <!-- Rule Compliance & Operational Audit Stream -->
      <section class="rx-bento-even rx-reveal" style="--i:4;">
        <div class="rx-card" id="dashRuleAuditCard">
          <div class="rx-card-header">
            <div>
              <h2 class="rx-card-title">Rule Compliance &amp; Fatigue Guard</h2>
              <p class="rx-card-subtitle">Automated checks across loaded monthly roster</p>
            </div>
            <span class="rx-pill is-neutral" id="dashRuleAuditBadge">—</span>
          </div>
          <div id="dashRuleAuditContainer" aria-busy="true">${skeletonRowsHtml(3)}</div>
        </div>

        <div class="rx-card">
          <div class="rx-card-header">
            <div>
              <h2 class="rx-card-title">Operational Audit Stream</h2>
              <p class="rx-card-subtitle" id="auditStreamTimestamp">Last checked: Syncing…</p>
            </div>
          </div>
          <div id="dashboardAuditStreamContainer" class="flex flex-col gap-2" style="max-height:320px;overflow-y:auto;" aria-busy="true">${skeletonRowsHtml(3)}</div>
        </div>
      </section>
    `;

    // Bind timeframe pills
    this.el.querySelectorAll('[data-trend-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.trendRange = btn.dataset.trendRange;
        this.el.querySelectorAll('[data-trend-range]').forEach((b) => b.classList.toggle('is-active', b === btn));
        this.renderChart();
      });
    });

    this.el.querySelectorAll('[data-jump-tab]').forEach((btn) => {
      btn.addEventListener('click', () => this.app.switchTab(btn.dataset.jumpTab));
    });
    this.el.querySelectorAll('[data-jump-more]').forEach((btn) => {
      btn.addEventListener('click', () => this.app.openMoreSection(btn.dataset.jumpMore));
    });
    this.el.querySelector('#btnDashExportXlsx')?.addEventListener('click', () => this.app.exportActiveRoster());
    this.el.querySelector('#btnDashOpenLeaves')?.addEventListener('click', () => this.app.openMoreSection('leaves'));
    this.el.querySelector('#btnDashTriggerAudit')?.addEventListener('click', () => this.render());
    this.el.querySelector('#btnDashFullAuditModal')?.addEventListener('click', () => this.openFullAuditModal());
    this.loadCelebrations();

    window.addEventListener('rosterx:themechange', () => {
      if (this.el && !this.el.classList.contains('hidden')) this.renderChart();
    });
  }

  async loadCelebrations() {
    const banner = this.el?.querySelector('#dashCelebrationsBanner');
    if (!banner) return;
    const res = await apiGet('/api/celebrations/today');
    const items = res.data?.celebrations || res.data?.items || [];
    if (!res.ok || !Array.isArray(items) || items.length === 0) {
      banner.classList.add('hidden');
      return;
    }
    banner.className = 'rx-celebration-banner rx-reveal';
    banner.innerHTML = `
      <span class="rx-icon-tile is-amber"><i class="ph ph-confetti" aria-hidden="true"></i></span>
      <div class="flex-1 min-w-0">
        <div class="font-bold text-sm">Today's Celebrations</div>
        <div class="text-xs text-muted">${items.map((c) => escapeHtml(c.message || `${c.name || 'Team Member'} (${c.type || 'celebration'})`)).join(' • ')}</div>
      </div>
    `;
  }

  openFullAuditModal() {
    const audit = computeComplianceAudit(this.app.state.roster);
    openModal({
      title: 'Full Rule Compliance & Fatigue Audit',
      subtitle: this.app.state.roster?.periodKey ? monthLabel(this.app.state.roster.periodKey) : 'Active period',
      wide: true,
      bodyHtml: !audit
        ? emptyStateHtml({ icon: 'ph-shield', title: 'Not enough data yet', subtitle: 'Load a monthly roster to inspect rule checks.' })
        : audit.violations.length === 0
          ? emptyStateHtml({ icon: 'ph-check-circle', title: 'Zero violations detected', subtitle: `${audit.passedChecks}/${audit.totalChecks} checks passed.` })
          : `<div class="flex flex-col gap-2" style="max-height:420px;overflow-y:auto;">${audit.violations.map((v) => `
              <div class="rx-alert ${v.severity === 'high' ? 'is-error' : 'is-warning'}">
                <i class="ph ph-warning-circle"></i>
                <div><strong>${escapeHtml(v.title)}</strong><div class="text-xs">${escapeHtml(v.detail)}</div></div>
              </div>
            `).join('')}</div>`,
      footerHtml: `<button type="button" class="rx-btn rx-btn-outline" data-rx-modal-close>Close</button>`
    });
  }

  render() {
    if (!this.el) return;
    const { roster, engineers, leaveQueue, auditLogs, isRosterAvailable } = this.app.state;

    // 1. KPI Strip (Zero fake values!)
    const totalTeam = Array.isArray(engineers) && engineers.length > 0
      ? engineers.filter((e) => String(e?.status || 'Active').toLowerCase() !== 'resigned').length
      : (roster?.rows?.length || null);
    const totalTeamEl = this.el.querySelector('#kpiTotalTeam');
    animateCounter(totalTeamEl, totalTeam);
    this.el.querySelector('#kpiTotalTeamSub').textContent = totalTeam !== null
      ? `${(engineers || []).length || roster?.rows?.length || 0} directory records`
      : 'Data unavailable';

    const istNow = getIstNow();
    const curDay = istNow.getDate();
    const morning = [];
    const afternoon = [];
    const night = [];
    const noDuty = [];

    if (roster && roster.available) {
      roster.rows.forEach((row) => {
        const code = row.shifts[curDay] || '';
        if (code === 'FS' || code === 'FG' || code === 'G') morning.push({ name: row.name, code });
        else if (code === 'SG' || code === 'SS') afternoon.push({ name: row.name, code });
        else if (code === 'NS') night.push({ name: row.name, code });
        else if (code) noDuty.push({ name: row.name, code });
      });
    }

    const onDutyCount = roster?.available ? morning.length + afternoon.length + night.length : null;
    animateCounter(this.el.querySelector('#kpiOnDuty'), onDutyCount);
    this.el.querySelector('#kpiOnDutyPct').textContent = (onDutyCount !== null && totalTeam > 0)
      ? `(${Math.round((onDutyCount / totalTeam) * 100)}%)`
      : '';
    this.el.querySelector('#kpiOnDutySub').textContent = roster?.available
      ? `Day ${curDay} • NS ${night.length}`
      : 'Roster unavailable';

    const audit = computeComplianceAudit(roster);
    const compEl = this.el.querySelector('#kpiCompliance');
    if (audit && audit.compliancePct !== null) {
      animateCounter(compEl, audit.compliancePct, { suffix: '%', decimals: 1 });
      this.el.querySelector('#kpiComplianceSub').textContent = `${audit.passedChecks}/${audit.totalChecks} checks passed`;
      this.el.querySelector('#kpiComplianceRing').innerHTML = kpiRingSvg(audit.compliancePct);
    } else {
      compEl.textContent = '—';
      this.el.querySelector('#kpiComplianceSub').textContent = 'Not enough data yet';
      this.el.querySelector('#kpiComplianceRing').innerHTML = kpiRingSvg(null);
    }

    const pendingCount = Array.isArray(leaveQueue)
      ? leaveQueue.filter((r) => String(r?.status || '').toLowerCase() === 'pending').length
      : null;
    animateCounter(this.el.querySelector('#kpiPending'), pendingCount);
    this.el.querySelector('#kpiPendingSub').textContent = pendingCount !== null
      ? (pendingCount === 0 ? 'Queue clear' : 'Awaiting admin review')
      : 'Queue unavailable';
    this.el.querySelector('#dashLeaveTileSub').textContent = pendingCount !== null
      ? `${pendingCount} pending request${pendingCount === 1 ? '' : 's'}`
      : 'Status unavailable';

    const alertCount = audit ? audit.violationCount : (roster?.available ? night.length : null);
    animateCounter(this.el.querySelector('#kpiAlerts'), alertCount);
    this.el.querySelector('#kpiAlertsSub').textContent = audit
      ? `${audit.violationCount} violation${audit.violationCount === 1 ? '' : 's'} • ${night.length} NS today`
      : 'Data unavailable';

    // 2. Export Summary
    const pLabel = roster?.periodKey ? monthLabel(roster.periodKey) : 'Active period';
    this.el.querySelector('#dashExportPeriodLabel').textContent = pLabel;
    this.el.querySelector('#dashExportCountPill').textContent = roster?.available ? `${roster.rows.length} Members` : 'No data';

    // 3. Chart & Distribution
    this.renderChart();
    const distBox = this.el.querySelector('#rxDistributionBox');
    distBox.setAttribute('aria-busy', 'false');
    renderShiftDistributionBars(distBox, buildShiftDistribution(roster));

    // 4. Coverage Radar
    this.el.querySelector('#radarDateLabel').textContent =
      `Day ${curDay} • ${monthLabel(roster?.periodKey || this.app.state.periodKey)} (IST)`;

    const fillBucket = (id, countId, list) => {
      const box = this.el.querySelector(`#${id}`);
      const c = this.el.querySelector(`#${countId}`);
      if (!box) return;
      box.setAttribute('aria-busy', 'false');
      if (c) c.textContent = roster?.available ? String(list.length) : '—';
      if (!roster?.available) {
        box.innerHTML = `<div class="text-xs text-muted">Roster unavailable</div>`;
        return;
      }
      if (list.length === 0) {
        box.innerHTML = `<div class="text-xs text-muted">None assigned</div>`;
        return;
      }
      box.innerHTML = list.map((m) => `
        <div class="rx-engineer-chip">
          <span class="truncate">${escapeHtml(m.name)}</span>
          ${shiftBadgeHtml(m.code)}
        </div>
      `).join('');
    };

    fillBucket('radarMorningEngineers', 'radarMorningCount', morning);
    fillBucket('radarAfternoonEngineers', 'radarAfternoonCount', afternoon);
    fillBucket('radarNightEngineers', 'radarNightCount', night);
    fillBucket('radarNoDutyEngineers', 'radarNoDutyCount', noDuty);
    announceStatus(this.el.querySelector('#radarLoadingStatus'), isRosterAvailable ? 'Coverage radar updated.' : 'Coverage radar unavailable.');

    // 5. Rule Compliance Stream
    const ruleBox = this.el.querySelector('#dashRuleAuditContainer');
    const ruleBadge = this.el.querySelector('#dashRuleAuditBadge');
    ruleBox.setAttribute('aria-busy', 'false');
    if (!audit) {
      ruleBadge.textContent = 'Unavailable';
      ruleBadge.className = 'rx-pill is-neutral';
      ruleBox.innerHTML = emptyStateHtml({ icon: 'ph-shield', title: 'Not enough data yet', subtitle: 'Load a monthly roster to evaluate compliance rules.' });
    } else if (audit.violations.length === 0) {
      ruleBadge.textContent = 'All Clear';
      ruleBadge.className = 'rx-pill is-emerald';
      ruleBox.innerHTML = emptyStateHtml({ icon: 'ph-check-circle', title: 'Zero fatigue or coverage violations', subtitle: `${audit.passedChecks} checks passed for ${pLabel}.` });
    } else {
      ruleBadge.textContent = `${audit.violations.length} Alert${audit.violations.length === 1 ? '' : 's'}`;
      ruleBadge.className = 'rx-pill is-rose';
      ruleBox.innerHTML = `<div class="flex flex-col gap-2" style="max-height:280px;overflow-y:auto;">${audit.violations.slice(0, 12).map((v) => `
        <div class="rx-alert ${v.severity === 'high' ? 'is-error' : 'is-warning'}">
          <i class="ph ph-warning-circle" style="margin-top:2px;" aria-hidden="true"></i>
          <div class="min-w-0">
            <div class="font-semibold text-xs">${escapeHtml(v.title)}</div>
            <div class="text-xs opacity-90">${escapeHtml(v.detail)}</div>
          </div>
        </div>
      `).join('')}</div>`;
    }

    // 6. Operational Audit Stream
    const logBox = this.el.querySelector('#dashboardAuditStreamContainer');
    const tsLabel = this.el.querySelector('#auditStreamTimestamp');
    logBox.setAttribute('aria-busy', 'false');
    tsLabel.textContent = `Last checked: ${formatIstTimestamp(Date.now())}`;
    if (!Array.isArray(auditLogs)) {
      logBox.innerHTML = emptyStateHtml({ icon: 'ph-cloud-slash', title: 'Audit stream unavailable', subtitle: 'Could not load recent notifications/activity.' });
    } else if (auditLogs.length === 0) {
      logBox.innerHTML = emptyStateHtml({ icon: 'ph-clock-counter-clockwise', title: 'No recent audit events', subtitle: 'Operational events will appear here automatically.' });
    } else {
      logBox.innerHTML = auditLogs.slice(0, 15).map((ev) => `
        <div class="rx-engineer-chip" style="align-items:flex-start;flex-direction:column;gap:4px;">
          <div class="flex items-center justify-between w-full gap-2">
            <span class="font-semibold text-xs truncate">${escapeHtml(ev.title || ev.category || 'Activity')}</span>
            <span class="text-xs text-subtle shrink-0">${escapeHtml(ev.date_str || formatIstTimestamp(ev.created_at || ev.timestamp))}</span>
          </div>
          <span class="text-xs text-muted">${escapeHtml(ev.message || ev.raw_message || '')}</span>
        </div>
      `).join('');
    }
    announceStatus(this.el.querySelector('#auditStreamLoadingStatus'), 'Audit stream updated.');
  }

  renderChart() {
    const box = this.el?.querySelector('#rxTrendChartBox');
    if (!box) return;
    box.setAttribute('aria-busy', 'false');
    const series = buildTrendSeries(this.app.state.roster, this.app.state.leaveQueue || [], this.app.state.swaps || [], this.trendRange);

    const pillDays = this.el.querySelector('#chartPillDays');
    const pillSwaps = this.el.querySelector('#chartPillSwaps');
    const pillPeriod = this.el.querySelector('#chartPillPeriod');
    if (pillDays) pillDays.textContent = series.totalDaysWithData ? `${series.totalDaysWithData} Days` : '— Days';
    if (pillSwaps) pillSwaps.textContent = Number.isFinite(series.totalSwapsLeaves) ? `${series.totalSwapsLeaves} Swaps/Leaves` : '—';
    if (pillPeriod) pillPeriod.textContent = this.app.state.roster?.periodKey ? monthLabel(this.app.state.roster.periodKey, 'short') : '—';

    renderTrendChart(box, series);
  }
}
