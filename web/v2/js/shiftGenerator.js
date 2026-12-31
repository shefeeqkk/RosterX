// Copied from web/js/shiftGenerator.js for /v2/ isolated preview.
/**
 * RosterX — Shift Roster Generator Controller (shiftGenerator.js)
 * Dedicated helper modal for automated Night Shift (NS) and Baseline (OFF, L, Swaps) scheduling.
 * 
 * Rules Enforced:
 * 1. 24/7 Night Coverage: Exactly 1 engineer on NS per calendar day.
 * 2. Consecutive blocks: 1 to 5 nights maximum per engineer.
 * 3. Inviolable baseline: OFF, Approved Leaves (L), and Swaps are preserved as locked fixtures.
 * 4. Per-engineer settings:
 *    - Flexible: 1 to 5 day blocks based on fair rotation.
 *    - Fixed 5 Nights: Guaranteed 5 nights for engineers with specific monthly quota requests.
 *    - Excluded: Never assigned night shifts (0 NS).
 * 5. Admin Web only: Previews generated schedule with 1-click apply to active grid.
 */

import { monthLabel, daysInMonth } from './dateUtils.js?v=2.5.18';

export class ShiftGeneratorController {
  constructor(app) {
    this.app = app;
    this.dom = {};
    this.currentGeneratedResult = null;
    this.engineerRules = {}; // uname -> { mode: 'flexible' | 'fixed_5' | 'excluded', fixed_nights: 5, preferred_start_day: null }
  }

  init() {
    this.cacheDom();
    this.bindEvents();
  }

  cacheDom() {
    this.dom = {
      modal: document.getElementById('shiftGeneratorModal'),
      btnClose: document.getElementById('btnCloseShiftGeneratorModal'),
      btnCancel: document.getElementById('btnCancelShiftGenerator'),
      btnTriggerHeader: document.getElementById('btnOpenShiftGeneratorModal'),
      btnTriggerToolbar: document.getElementById('btnToolbarShiftGenerator'),
      monthSelect: document.getElementById('sgMonthSelect'),
      engineersListContainer: document.getElementById('sgEngineersListContainer'),
      capacityAlertContainer: document.getElementById('sgCapacityAlertContainer'),
      btnPreFillOnly: document.getElementById('btnPreFillOnly'),
      btnRun: document.getElementById('btnRunShiftGenerator'),
      btnApply: document.getElementById('btnApplyShiftGenerator'),
      previewSection: document.getElementById('sgPreviewSection'),
      statsBadges: document.getElementById('sgStatsBadges'),
      previewGridContainer: document.getElementById('sgPreviewGridContainer'),
    };
  }

  bindEvents() {
    if (this.dom.btnTriggerHeader) {
      this.dom.btnTriggerHeader.addEventListener('click', () => this.openModal());
    }
    if (this.dom.btnTriggerToolbar) {
      this.dom.btnTriggerToolbar.addEventListener('click', () => this.openModal());
    }
    if (this.dom.btnClose) {
      this.dom.btnClose.addEventListener('click', () => this.closeModal());
    }
    if (this.dom.btnCancel) {
      this.dom.btnCancel.addEventListener('click', () => this.closeModal());
    }
    if (this.dom.monthSelect) {
      this.dom.monthSelect.addEventListener('change', () => this.onMonthChange());
    }
    if (this.dom.btnPreFillOnly) {
      this.dom.btnPreFillOnly.addEventListener('click', () => this.generateDraft(true));
    }
    if (this.dom.btnRun) {
      this.dom.btnRun.addEventListener('click', () => this.generateDraft(false));
    }
    if (this.dom.btnApply) {
      this.dom.btnApply.addEventListener('click', () => this.applyToActiveGrid());
    }
  }

  openModal() {
    if (!this.dom.modal) return;
    this.populateMonthOptions();
    this.populateEngineersList();
    this.dom.modal.classList.remove('hidden');
    // Hide preview on fresh open
    if (this.dom.previewSection) {
      this.dom.previewSection.classList.add('hidden');
    }
    if (this.dom.btnApply) {
      this.dom.btnApply.classList.add('hidden');
    }
  }

  closeModal() {
    if (!this.dom.modal) return;
    this.dom.modal.classList.add('hidden');
  }

  populateMonthOptions() {
    if (!this.dom.monthSelect) return;
    this.dom.monthSelect.innerHTML = '';

    const currentYear = this.app.state.currentYear || new Date().getFullYear();
    const currentMonth = this.app.state.currentMonth || new Date().getMonth() + 1;
    const currentKey = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;

    // Provide past 1 month, current month, and next 6 months
    const options = [];
    const baseDate = new Date(currentYear, currentMonth - 2, 1);
    for (let i = 0; i < 8; i++) {
      const d = new Date(baseDate.getFullYear(), baseDate.getMonth() + i, 1);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const key = `${y}-${String(m).padStart(2, '0')}`;
      options.push({
        key,
        label: monthLabel(key, 'long')
      });
    }

    options.forEach(opt => {
      const optEl = document.createElement('option');
      optEl.value = opt.key;
      optEl.textContent = opt.label;
      if (opt.key === currentKey) {
        optEl.selected = true;
      }
      this.dom.monthSelect.appendChild(optEl);
    });
  }

  onMonthChange() {
    // Reset preview on month switch
    if (this.dom.previewSection) {
      this.dom.previewSection.classList.add('hidden');
    }
    if (this.dom.btnApply) {
      this.dom.btnApply.classList.add('hidden');
    }
    this.populateEngineersList();
  }

  getEligibleEngineers() {
    const list = this.app.state.engineersList || [];
    return list.filter(eng => {
      const role = String(eng.role || '').toLowerCase();
      const status = String(eng.status || '').toLowerCase();
      if (role === 'admin' || role === 'manager') return false;
      if (status === 'resigned') return false;
      if (eng.include_in_roster === false) return false;
      return true;
    });
  }

  populateEngineersList() {
    if (!this.dom.engineersListContainer) return;
    const engineers = this.getEligibleEngineers();

    if (!engineers.length) {
      this.dom.engineersListContainer.innerHTML = `
        <div class="p-4 text-center text-xs text-slate-400">
          No eligible active engineers found.
        </div>
      `;
      return;
    }

    this.dom.engineersListContainer.innerHTML = engineers.map(eng => {
      const uname = String(eng.username || eng.id || '').trim().toLowerCase();
      const name = eng.name || eng.full_name || uname;
      const rawOffs = (Array.isArray(eng.default_weekly_offs) && eng.default_weekly_offs.length > 0)
        ? eng.default_weekly_offs
        : ((typeof this.app.getEngineerWeekOffs === 'function')
            ? this.app.getEngineerWeekOffs(eng)
            : []);
      const offStr = rawOffs.map(x => String(x).slice(0, 3)).join(', ') || 'None';

      const currentRule = this.engineerRules[uname] || { mode: 'flexible' };
      const isFlex = currentRule.mode === 'flexible' || !currentRule.mode;
      const isFixed5 = currentRule.mode === 'continuous_5' || currentRule.mode === 'fixed_5' || currentRule.mode === 'continuous';
      const isExcluded = currentRule.mode === 'excluded';
      const monthlyCap = parseInt(currentRule.max_monthly_nights ?? currentRule.monthly_cap ?? 5, 10);
      const safeCap = (!isNaN(monthlyCap) && monthlyCap >= 1 && monthlyCap <= 7) ? monthlyCap : 5;
      const maxBlock = parseInt(currentRule.max_consecutive_nights || Math.max(5, safeCap), 10);

      return `
        <div class="p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition" data-uname="${uname}">
          <div class="flex items-center gap-3">
            <div class="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center font-bold text-xs text-slate-700 dark:text-slate-300">
              ${name.charAt(0).toUpperCase()}
            </div>
            <div>
              <div class="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                ${name}
                <span class="text-[10px] font-mono text-slate-400">@${uname}</span>
              </div>
              <div class="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <span>Offs:</span>
                <span class="font-semibold text-red-500 dark:text-red-400">${offStr}</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <!-- Mode Radio Pills -->
            <div class="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700 text-[11px]">
              <button type="button" class="sg-mode-btn px-2.5 py-1 rounded-lg font-bold transition ${isFlex ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'}" data-uname="${uname}" data-mode="flexible">
                Flexible
              </button>
              <button type="button" class="sg-mode-btn px-2.5 py-1 rounded-lg font-bold transition ${isFixed5 ? 'bg-amber-500 text-slate-950 shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'}" data-uname="${uname}" data-mode="continuous_5" title="Guaranteed continuous nights matching Cap (pushes default weekly OFF if Start day overlaps)">
                ⭐ Continuous${isFixed5 ? ` (${safeCap})` : ''}
              </button>
              <button type="button" class="sg-mode-btn px-2.5 py-1 rounded-lg font-bold transition ${isExcluded ? 'bg-red-600 text-white shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'}" data-uname="${uname}" data-mode="excluded" title="Zero night shifts assigned">
                🚫 Excluded
              </button>
            </div>

            <!-- Block Limit / Split Selector -->
            <div class="sg-block-wrap ${isExcluded ? 'hidden' : 'flex'} items-center gap-1" id="sgBlockWrap_${uname}">
              <span class="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Block:</span>
              <select class="sg-block-select text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-slate-800 dark:text-slate-200 shadow-2xs" data-uname="${uname}" title="Max consecutive nights / split preference">
                <option value="7" ${maxBlock === 7 ? 'selected' : ''}>1–7 Nights</option>
                <option value="6" ${maxBlock === 6 ? 'selected' : ''}>1–6 Nights</option>
                <option value="5" ${maxBlock === 5 ? 'selected' : ''}>1–5 Nights (Normal)</option>
                <option value="4" ${maxBlock === 4 ? 'selected' : ''}>Max 4</option>
                <option value="3" ${maxBlock === 3 ? 'selected' : ''}>Max 3 (Split)</option>
                <option value="2" ${maxBlock === 2 ? 'selected' : ''}>Max 2 (Split)</option>
                <option value="1" ${maxBlock === 1 ? 'selected' : ''}>Single (1 Night Only)</option>
              </select>
            </div>

            <!-- Monthly Cap Selector -->
            <div class="sg-cap-wrap ${isExcluded ? 'hidden' : 'flex'} items-center gap-1" id="sgCapWrap_${uname}">
              <span class="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Cap:</span>
              <select class="sg-cap-select text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-slate-800 dark:text-slate-200 shadow-2xs" data-uname="${uname}" title="Monthly maximum night shift cap (also sets Continuous night count)">
                <option value="7" ${safeCap === 7 ? 'selected' : ''}>7 Nights (+2 Extra)</option>
                <option value="6" ${safeCap === 6 ? 'selected' : ''}>6 Nights (+1 Extra)</option>
                <option value="5" ${safeCap === 5 ? 'selected' : ''}>5 Nights (Std)</option>
                <option value="4" ${safeCap === 4 ? 'selected' : ''}>4 Nights</option>
                <option value="3" ${safeCap === 3 ? 'selected' : ''}>3 Nights</option>
                <option value="2" ${safeCap === 2 ? 'selected' : ''}>2 Nights</option>
                <option value="1" ${safeCap === 1 ? 'selected' : ''}>1 Night</option>
              </select>
            </div>

            <!-- Optional preferred start day for Continuous -->
            <div class="sg-start-day-wrap ${isFixed5 ? 'flex' : 'hidden'} items-center gap-1" id="sgStartWrap_${uname}">
              <span class="text-[10px] text-slate-500 font-bold">Start:</span>
              <input type="number" min="1" max="31" placeholder="Auto" value="${currentRule.preferred_start_day || ''}" class="sg-start-input w-14 px-1.5 py-1 text-[11px] font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center" data-uname="${uname}" title="Exact starting day (1-31). Overlapped default weekly OFFs are pushed to the nearest free day." />
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Attach event listeners to mode buttons
    this.dom.engineersListContainer.querySelectorAll('.sg-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const uname = btn.dataset.uname;
        const mode = btn.dataset.mode;
        this.setEngineerMode(uname, mode);
      });
    });

    // Attach event listeners to block select dropdowns
    this.dom.engineersListContainer.querySelectorAll('.sg-block-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const uname = sel.dataset.uname;
        const val = parseInt(sel.value, 10);
        if (!this.engineerRules[uname]) {
          this.engineerRules[uname] = { mode: 'flexible' };
        }
        this.engineerRules[uname].max_consecutive_nights = (!isNaN(val) && val >= 1 && val <= 10) ? val : 5;
      });
    });

    // Attach event listeners to monthly cap select dropdowns
    this.dom.engineersListContainer.querySelectorAll('.sg-cap-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const uname = sel.dataset.uname;
        const val = parseInt(sel.value, 10);
        if (!this.engineerRules[uname]) {
          this.engineerRules[uname] = { mode: 'flexible' };
        }
        const capVal = (!isNaN(val) && val >= 1 && val <= 10) ? val : 5;
        this.engineerRules[uname].max_monthly_nights = capVal;
        const curMode = this.engineerRules[uname].mode;
        if (curMode === 'continuous_5' || curMode === 'fixed_5' || curMode === 'continuous') {
          this.engineerRules[uname].fixed_nights = capVal;
          // Auto-align Block ceiling when raising Cap in Continuous mode
          if ((this.engineerRules[uname].max_consecutive_nights || 5) >= 5 || capVal > (this.engineerRules[uname].max_consecutive_nights || 5)) {
            this.engineerRules[uname].max_consecutive_nights = Math.max(capVal, 5);
            const blockSel = this.dom.engineersListContainer.querySelector(`.sg-block-select[data-uname="${uname}"]`);
            if (blockSel && capVal >= 5) blockSel.value = String(capVal);
          }
          const contBtn = this.dom.engineersListContainer.querySelector(`.sg-mode-btn[data-uname="${uname}"][data-mode="continuous_5"]`);
          if (contBtn) contBtn.textContent = `⭐ Continuous (${capVal})`;
        } else if (this.engineerRules[uname].fixed_nights) {
          this.engineerRules[uname].fixed_nights = Math.min(this.engineerRules[uname].fixed_nights, capVal);
        }
        this.updateCapacityIndicator();
      });
    });

    const syncStartInput = (inp) => {
      const uname = inp.dataset.uname;
      const val = parseInt(inp.value, 10);
      if (!this.engineerRules[uname]) {
        this.engineerRules[uname] = { mode: 'continuous_5' };
      }
      this.engineerRules[uname].preferred_start_day = (!isNaN(val) && val >= 1 && val <= 31) ? val : null;
    };
    this.dom.engineersListContainer.querySelectorAll('.sg-start-input').forEach(inp => {
      inp.addEventListener('input', () => syncStartInput(inp));
      inp.addEventListener('change', () => syncStartInput(inp));
    });

    this.updateCapacityIndicator();
  }

  updateCapacityIndicator(shortfallData = null) {
    if (!this.dom.capacityAlertContainer) return;
    const selectedMonth = this.dom.monthSelect ? this.dom.monthSelect.value : null;
    let totalDays = 31;
    if (selectedMonth) {
      const parts = selectedMonth.split('-');
      const y = parseInt(parts[0], 10) || 2026;
      const m = parseInt(parts[1], 10) || 12;
      totalDays = new Date(y, m, 0).getDate();
    }

    const engineers = this.getEligibleEngineers();
    let totalCapacity = 0;
    const excludedList = [];
    const flexList = [];

    engineers.forEach(eng => {
      const uname = String(eng.username || eng.id || '').trim().toLowerCase();
      const name = eng.name || eng.full_name || uname;
      const rule = this.engineerRules[uname] || { mode: 'flexible' };
      const mode = rule.mode || 'flexible';
      if (mode === 'excluded') {
        excludedList.push({ uname, name });
      } else if (mode === 'continuous_5' || mode === 'fixed_5' || mode === 'continuous') {
        const capVal = parseInt(rule.max_monthly_nights ?? rule.monthly_cap ?? rule.fixed_nights ?? 5, 10);
        const c = (!isNaN(capVal) && capVal >= 1) ? capVal : 5;
        totalCapacity += c;
      } else {
        const c = parseInt(rule.max_monthly_nights ?? rule.monthly_cap ?? 5, 10);
        totalCapacity += c;
        flexList.push({ uname, name, cap: c });
      }
    });

    const activeCount = engineers.length - excludedList.length;
    const deficit = totalDays - totalCapacity;

    if (deficit > 0 || (shortfallData && shortfallData.capacity_shortfall)) {
      const effDeficit = deficit > 0 ? deficit : (shortfallData ? shortfallData.deficit : 1);
      this.dom.capacityAlertContainer.innerHTML = `
        <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-950 dark:text-amber-200 text-xs shadow-xs">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse"></span>
              <span class="font-extrabold text-amber-900 dark:text-amber-300 tracking-wide uppercase text-[11px]">
                Capacity Shortfall: ${totalDays} Nights Required • Current: ${totalCapacity} Nights (Deficit: ${effDeficit} Night${effDeficit > 1 ? 's' : ''})
              </span>
            </div>
            <span class="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-900 dark:text-amber-200 font-bold border border-amber-500/30">Strict Cap Enforced</span>
          </div>
          <p class="mt-1.5 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
            With ${activeCount} active engineers under current caps, 24/7 coverage cannot be completed without exceeding constraints. Adjust a Cap or include an excluded engineer below.
          </p>
          <div class="mt-2.5 pt-2 border-t border-amber-500/20 flex flex-wrap items-center gap-2">
            <span class="font-bold text-[11px] text-slate-800 dark:text-slate-200">Quick Resolve Options:</span>
            ${excludedList.map(e => `
              <button type="button" class="sg-quick-include-btn cursor-pointer px-2.5 py-1 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-950 font-black text-[11px] transition shadow-xs flex items-center gap-1" data-uname="${e.uname}">
                <i class="ph ph-user-plus"></i> Include ${e.name} (1 Night)
              </button>
            `).join('')}
            ${flexList.map(e => `
              <button type="button" class="sg-quick-extra-btn cursor-pointer px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold text-[11px] transition shadow-xs flex items-center gap-1" data-uname="${e.uname}">
                <i class="ph ph-plus-circle"></i> Grant 6th Night to ${e.name}
              </button>
            `).join('')}
          </div>
        </div>
      `;

      // Attach handlers to quick resolve buttons
      this.dom.capacityAlertContainer.querySelectorAll('.sg-quick-include-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const u = btn.dataset.uname;
          this.setEngineerMode(u, 'flexible');
          if (!this.engineerRules[u]) this.engineerRules[u] = {};
          this.engineerRules[u].max_consecutive_nights = 1;
          this.engineerRules[u].max_monthly_nights = 1;
          this.populateEngineersList();
        });
      });

      this.dom.capacityAlertContainer.querySelectorAll('.sg-quick-extra-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const u = btn.dataset.uname;
          if (!this.engineerRules[u]) this.engineerRules[u] = {};
          this.engineerRules[u].max_monthly_nights = 6;
          this.populateEngineersList();
        });
      });
    } else {
      this.dom.capacityAlertContainer.innerHTML = `
        <div class="px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-900 dark:text-emerald-200 text-xs flex items-center justify-between">
          <div class="flex items-center gap-2">
            <i class="ph ph-check-circle text-emerald-600 dark:text-emerald-400 text-sm"></i>
            <span class="font-bold text-[11px]">Capacity Balanced: ${totalCapacity} available nights across ${activeCount} active engineers (Target: ${totalDays} nights)</span>
          </div>
          <span class="text-[10px] font-mono text-emerald-700 dark:text-emerald-300">100% 24/7 Coverage Achievable</span>
        </div>
      `;
    }
  }

  setEngineerMode(uname, mode) {
    if (!this.engineerRules[uname]) {
      this.engineerRules[uname] = {};
    }
    this.engineerRules[uname].mode = mode;
    const userCap = parseInt(this.engineerRules[uname]?.max_monthly_nights ?? this.engineerRules[uname]?.monthly_cap ?? 5, 10);
    const safeCap = (!isNaN(userCap) && userCap >= 1) ? userCap : 5;
    if (mode === 'continuous_5' || mode === 'fixed_5' || mode === 'continuous') {
      this.engineerRules[uname].fixed_nights = safeCap;
      if (safeCap > (this.engineerRules[uname].max_consecutive_nights || 5)) {
        this.engineerRules[uname].max_consecutive_nights = safeCap;
      }
    } else {
      // Clear stale Continuous fields so Flexible / Excluded engineers are never treated as fixed blocks
      delete this.engineerRules[uname].fixed_nights;
      delete this.engineerRules[uname].preferred_start_day;
    }

    const row = this.dom.engineersListContainer.querySelector(`[data-uname="${uname}"]`);
    if (row) {
      row.querySelectorAll('.sg-mode-btn').forEach(b => {
        const bMode = b.dataset.mode;
        const isSelected = (bMode === mode) ||
          ((mode === 'continuous_5' || mode === 'fixed_5' || mode === 'continuous') && (bMode === 'continuous_5' || bMode === 'fixed_5' || bMode === 'continuous'));
        if (bMode === 'continuous_5' || bMode === 'fixed_5' || bMode === 'continuous') {
          b.textContent = isSelected ? `⭐ Continuous (${safeCap})` : '⭐ Continuous';
        }
        if (isSelected) {
          if (bMode === 'flexible') {
            b.className = 'sg-mode-btn px-2.5 py-1 rounded-lg font-bold transition bg-indigo-600 text-white shadow-xs';
          } else if (bMode === 'continuous_5' || bMode === 'fixed_5' || bMode === 'continuous') {
            b.className = 'sg-mode-btn px-2.5 py-1 rounded-lg font-bold transition bg-amber-500 text-slate-950 shadow-xs';
          } else if (bMode === 'excluded') {
            b.className = 'sg-mode-btn px-2.5 py-1 rounded-lg font-bold transition bg-red-600 text-white shadow-xs';
          }
        } else {
          b.className = 'sg-mode-btn px-2.5 py-1 rounded-lg font-bold transition text-slate-600 dark:text-slate-400 hover:text-slate-900';
        }
      });

      const blockWrap = row.querySelector(`#sgBlockWrap_${uname}`);
      if (blockWrap) {
        if (mode === 'excluded') {
          blockWrap.classList.add('hidden');
          blockWrap.classList.remove('flex');
        } else {
          blockWrap.classList.remove('hidden');
          blockWrap.classList.add('flex');
        }
      }

      const capWrap = row.querySelector(`#sgCapWrap_${uname}`);
      if (capWrap) {
        if (mode === 'excluded') {
          capWrap.classList.add('hidden');
          capWrap.classList.remove('flex');
        } else {
          capWrap.classList.remove('hidden');
          capWrap.classList.add('flex');
        }
      }

      const startWrap = row.querySelector(`#sgStartWrap_${uname}`);
      if (startWrap) {
        if (mode === 'continuous_5' || mode === 'fixed_5' || mode === 'continuous') {
          startWrap.classList.remove('hidden');
          startWrap.classList.add('flex');
        } else {
          startWrap.classList.add('hidden');
          startWrap.classList.remove('flex');
          const startInp = startWrap.querySelector('.sg-start-input');
          if (startInp) startInp.value = '';
        }
      }
    }
    this.updateCapacityIndicator();
  }

  async generateDraft(baselineOnly = false) {
    const selectedMonth = this.dom.monthSelect ? this.dom.monthSelect.value : null;
    if (!selectedMonth) {
      if (typeof this.app.showToast === 'function') {
        this.app.showToast('Please select a target month', 'error');
      }
      return;
    }

    // Flush live DOM inputs and sanitize stale Continuous fields before sending request
    if (this.dom.engineersListContainer) {
      this.dom.engineersListContainer.querySelectorAll('.sg-start-input').forEach(inp => {
        const u = inp.dataset.uname;
        if (!this.engineerRules[u]) return;
        const m = this.engineerRules[u].mode;
        if (m === 'continuous_5' || m === 'fixed_5' || m === 'continuous') {
          const val = parseInt(inp.value, 10);
          this.engineerRules[u].preferred_start_day = (!isNaN(val) && val >= 1 && val <= 31) ? val : null;
        } else {
          delete this.engineerRules[u].preferred_start_day;
        }
      });
      this.dom.engineersListContainer.querySelectorAll('.sg-cap-select').forEach(sel => {
        const u = sel.dataset.uname;
        const val = parseInt(sel.value, 10);
        if (!this.engineerRules[u]) this.engineerRules[u] = { mode: 'flexible' };
        const capVal = (!isNaN(val) && val >= 1 && val <= 10) ? val : 5;
        this.engineerRules[u].max_monthly_nights = capVal;
        const m = this.engineerRules[u].mode;
        if (m === 'continuous_5' || m === 'fixed_5' || m === 'continuous') {
          this.engineerRules[u].fixed_nights = capVal;
        } else {
          delete this.engineerRules[u].fixed_nights;
          delete this.engineerRules[u].preferred_start_day;
        }
      });
    }

    if (baselineOnly && this.dom.btnPreFillOnly) {
      this.dom.btnPreFillOnly.disabled = true;
      this.dom.btnPreFillOnly.innerHTML = `<i class="ph ph-spinner animate-spin"></i> Pre-filling...`;
    } else if (this.dom.btnRun) {
      this.dom.btnRun.disabled = true;
      this.dom.btnRun.innerHTML = `<i class="ph ph-spinner animate-spin"></i> Solving 24/7 Coverage...`;
    }

    try {
      let headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      };
      if (this.app.atlasService && typeof this.app.atlasService.getAuthHeaders === 'function') {
        headers = this.app.atlasService.getAuthHeaders({ 'Content-Type': 'application/json' });
      } else {
        const token = (typeof localStorage !== 'undefined' && (localStorage.getItem('rosterx_auth_token') || localStorage.getItem('rosterx_token'))) ||
                      (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('rosterx_auth_token') || sessionStorage.getItem('rosterx_token'))) || '';
        if (token) headers['Authorization'] = `Bearer ${token}`;
      }

      const apiBase = (this.app.atlasService && typeof this.app.atlasService.getApiBase === 'function')
        ? this.app.atlasService.getApiBase()
        : '/api';
      const endpoint = `${apiBase.replace(/\/+$/, '')}/roster/generate-night-shifts`;

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          month: selectedMonth,
          engineer_rules: this.engineerRules,
          baseline_only: Boolean(baselineOnly),
          post_night_rest_days: (this.app.state.constraints && this.app.state.constraints.postNightRestDays) ? this.app.state.constraints.postNightRestDays : 2
        })
      });

      const result = await resp.json();
      if (!resp.ok || !result.success) {
        if (result && result.capacity_shortfall) {
          this.updateCapacityIndicator(result);
          if (typeof this.app.showToast === 'function') {
            this.app.showToast(result.message || 'Capacity shortfall under strict 5-night cap. Please choose a resolution option above.', 'warning');
          }
          return;
        }
        throw new Error(result.message || 'Solver failed to satisfy all night coverage constraints.');
      }

      this.currentGeneratedResult = result;
      this.renderPreview(result);

      if (typeof this.app.showToast === 'function') {
        if (baselineOnly) {
          this.app.showToast(`Baseline ready! Offs, Leaves & Swaps anchored for ${selectedMonth}.`);
        } else {
          this.app.showToast(`Full draft generated! 100% night coverage solved for ${selectedMonth}.`);
        }
      }
    } catch (err) {
      console.error('[ShiftGenerator] Error:', err);
      if (typeof this.app.showToast === 'function') {
        this.app.showToast(`Generation failed: ${err.message}`, 'error');
      }
      alert(`Shift Generator Error: ${err.message}\n\nPlease verify that enough non-excluded engineers are free on each day.`);
    } finally {
      if (this.dom.btnPreFillOnly) {
        this.dom.btnPreFillOnly.disabled = false;
        this.dom.btnPreFillOnly.innerHTML = `<i class="ph ph-calendar-check text-sm font-bold"></i> <span>Pre-Fill Baseline Only</span>`;
      }
      if (this.dom.btnRun) {
        this.dom.btnRun.disabled = false;
        this.dom.btnRun.innerHTML = `<i class="ph ph-sparkle text-amber-300 text-sm"></i> <span>Generate Full Roster</span>`;
      }
    }
  }

  renderPreview(result) {
    if (!this.dom.previewSection || !result) return;
    this.dom.previewSection.classList.remove('hidden');
    if (this.dom.btnApply) {
      this.dom.btnApply.classList.remove('hidden');
    }

    const isBaseline = Boolean(result.baseline_only);
    const stats = result.stats || {};

    // Render Stats
    if (this.dom.statsBadges) {
      if (isBaseline) {
        this.dom.statsBadges.innerHTML = `
          <span class="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold border border-amber-300 dark:border-amber-800 flex items-center gap-1">
            <i class="ph ph-calendar-check"></i> Baseline Only (Offs, Leaves & Swaps Anchored)
          </span>
          <span class="px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 font-bold border border-indigo-300 dark:border-indigo-800">
            ${stats.engineers_count || 0} Team Members
          </span>
        `;
      } else {
        this.dom.statsBadges.innerHTML = `
          <span class="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
            <i class="ph ph-check-circle"></i> ${stats.nights_scheduled || 0} / ${stats.total_days || 0} Nights (100% Coverage)
          </span>
          <span class="px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 font-bold border border-indigo-300 dark:border-indigo-800">
            ${stats.engineers_count || 0} Team Members
          </span>
        `;
      }
    }

    // Render Matrix Table Preview (plus continuity/pushed-OFF notices if any)
    if (this.dom.previewGridContainer) {
      const notes = [
        ...(Array.isArray(result.continuity_notes) ? result.continuity_notes : []),
        ...(Array.isArray(result.warnings) ? result.warnings : [])
      ].filter(Boolean);
      const safeEscape = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const notesHtml = notes.length > 0 ? `
        <div class="mb-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
          <div class="font-extrabold flex items-center gap-1.5"><i class="ph-fill ph-info text-amber-600 dark:text-amber-400"></i> Continuity &amp; Weekly OFF Adjustments</div>
          <ul class="list-disc pl-4 space-y-0.5 text-[10px]">
            ${notes.map(n => `<li>${safeEscape(n)}</li>`).join('')}
          </ul>
        </div>
      ` : '';

      const totalDays = result.total_days || 31;
      const rosterRows = result.roster || [];

      let headerHtml = notesHtml + `
        <table class="w-full text-left border-collapse border border-slate-200 dark:border-slate-800">
          <thead>
            <tr class="bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-700 dark:text-slate-300 font-extrabold">
              <th class="p-2 border border-slate-200 dark:border-slate-700 sticky left-0 bg-slate-100 dark:bg-slate-800 z-10 w-28">Engineer</th>
              <th class="p-1 border border-slate-200 dark:border-slate-700 text-center w-10">NS</th>
      `;

      for (let d = 1; d <= totalDays; d++) {
        headerHtml += `<th class="p-1 border border-slate-200 dark:border-slate-700 text-center min-w-[24px]">${d}</th>`;
      }
      headerHtml += `</tr></thead><tbody>`;

      let bodyHtml = '';
      rosterRows.forEach(row => {
        const nsCount = (row.shifts || []).filter(s => s === 'NS').length;
        bodyHtml += `
          <tr class="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 text-[10px] border-b border-slate-100 dark:border-slate-800">
            <td class="p-2 font-bold border border-slate-200 dark:border-slate-700 sticky left-0 bg-white dark:bg-slate-900 z-10 whitespace-nowrap">
              ${row.name}
            </td>
            <td class="p-1 font-bold text-center border border-slate-200 dark:border-slate-700 ${nsCount > 0 ? 'text-indigo-600 dark:text-indigo-400 font-extrabold' : 'text-slate-400'}">
              ${nsCount}
            </td>
        `;

        (row.shifts || []).forEach(shift => {
          let cellStyle = 'border border-slate-200 dark:border-slate-700 text-center font-bold ';
          let label = shift || '';
          if (shift === 'NS') {
            cellStyle += 'bg-indigo-600 text-white rounded-xs';
          } else if (shift === 'OFF') {
            cellStyle += 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400';
          } else if (shift === 'L') {
            cellStyle += 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300';
          } else if (shift && shift.startsWith('SW')) {
            cellStyle += 'bg-purple-100 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300';
          } else {
            cellStyle += 'text-slate-300 dark:text-slate-700';
          }
          bodyHtml += `<td class="${cellStyle}">${label}</td>`;
        });

        bodyHtml += `</tr>`;
      });

      bodyHtml += `</tbody></table>`;
      this.dom.previewGridContainer.innerHTML = headerHtml + bodyHtml;
    }
  }

  async applyToActiveGrid() {
    if (!this.currentGeneratedResult || !this.currentGeneratedResult.roster) {
      alert('No generated schedule available to apply.');
      return;
    }

    const genRoster = this.currentGeneratedResult.roster;
    const targetMonth = this.currentGeneratedResult.month;

    // Check if the current app month matches the generated month
    const curAppMonth = `${this.app.state.currentYear}-${String(this.app.state.currentMonth).padStart(2, '0')}`;
    if (curAppMonth !== targetMonth) {
      const confirmSwitch = confirm(
        `Generated schedule is for ${targetMonth}, but your grid is currently viewing ${curAppMonth}.\n\nDo you want to switch your active view to ${targetMonth} and apply the generated shifts?`
      );
      if (!confirmSwitch) return;

      const [y, m] = targetMonth.split('-').map(x => parseInt(x, 10));
      this.app.state.currentYear = y;
      this.app.state.currentMonth = m;
      if (this.app.dom.monthSelect) {
        this.app.dom.monthSelect.value = targetMonth;
      }
      if (typeof this.app.loadGridRosterForPeriod === 'function') {
        await this.app.loadGridRosterForPeriod(y, m);
      }
      if (typeof this.app.renderHeaders === 'function') {
        this.app.renderHeaders();
      }
    }

    // Snapshot for Undo / Redo (Ctrl+Z)
    if (typeof this.app.recordHistorySnapshot === 'function') {
      this.app.recordHistorySnapshot(this.currentGeneratedResult.baseline_only ? 'Pre-Fill Baseline' : 'Shift Generator');
    }

    // Merge or set generated shifts into app.state.gridRoster strictly by username
    const normalizeUname = (r) => String((r && r.username) || '').trim().toLowerCase();
    const normalizeName = (r) => String((r && r.name) || '').trim().toLowerCase();

    if (!Array.isArray(this.app.state.gridRoster) || this.app.state.gridRoster.length === 0) {
      this.app.state.gridRoster = genRoster.map(g => ({
        username: normalizeUname(g),
        name: g.name,
        shifts: Array.isArray(g.shifts) ? [...g.shifts] : [],
        status: g.status || 'Active',
        role: g.role || 'engineer',
        default_weekly_offs: g.default_weekly_offs || ['Saturday', 'Sunday']
      }));
    } else {
      genRoster.forEach(genRow => {
        const genUname = normalizeUname(genRow);
        const genName = normalizeName(genRow);

        const targetGridRow = this.app.state.gridRoster.find(r => {
          const u = normalizeUname(r);
          const n = normalizeName(r);
          if (genUname && u) return u === genUname;
          return genName && n === genName;
        });

        if (targetGridRow) {
          if (genUname) targetGridRow.username = genUname;
          if (genRow.name) targetGridRow.name = genRow.name;
          targetGridRow.shifts = [...genRow.shifts];
        } else {
          this.app.state.gridRoster.push({
            username: genUname,
            name: genRow.name,
            shifts: Array.isArray(genRow.shifts) ? [...genRow.shifts] : [],
            status: genRow.status || 'Active',
            role: genRow.role || 'engineer',
            default_weekly_offs: genRow.default_weekly_offs || ['Saturday', 'Sunday']
          });
        }
      });

      // Deduplicate defensively by canonical username
      const seenKeys = new Map();
      const deduped = [];
      const countNonEmpty = (r) => Array.isArray(r.shifts) ? r.shifts.filter(s => s && String(s).trim() !== '').length : 0;
      this.app.state.gridRoster.forEach(r => {
        const u = normalizeUname(r);
        const n = normalizeName(r);
        const key = u ? `u:${u}` : (n ? `n:${n}` : '');
        if (!key) {
          deduped.push(r);
          return;
        }
        if (!seenKeys.has(key)) {
          seenKeys.set(key, deduped.length);
          deduped.push(r);
        } else {
          const idx = seenKeys.get(key);
          if (countNonEmpty(r) > countNonEmpty(deduped[idx])) {
            deduped[idx] = r;
          }
        }
      });
      this.app.state.gridRoster = deduped;
    }

    // Immediately re-render active table, radar, footers and mark state dirty/saved
    if (typeof this.app.renderRoster === 'function') {
      this.app.renderRoster();
    }
    if (typeof this.app.renderDailyCoverage === 'function') {
      this.app.renderDailyCoverage();
    }
    if (typeof this.app.runRuleAudit === 'function') {
      this.app.runRuleAudit();
    }
    if (typeof this.app.saveCurrentGridRoster === 'function') {
      this.app.saveCurrentGridRoster();
    }
    if (this.app.atlasService && typeof this.app.atlasService.notifyStatusChange === 'function') {
      this.app.atlasService.notifyStatusChange('unsaved');
    }
    if (typeof this.app.updatePeriodIndicator === 'function') {
      this.app.updatePeriodIndicator();
    }
    if (typeof this.app.renderOverviewCoverageRadar === 'function') {
      this.app.renderOverviewCoverageRadar();
    }

    if (typeof this.app.showToast === 'function') {
      const modeText = this.currentGeneratedResult.baseline_only ? 'Baseline (Offs, Leaves & Swaps)' : 'Full Shift Roster (Offs, Leaves & Nights)';
      this.app.showToast(`Applied ${modeText} to ${targetMonth}! Review and click 'Save & Publish' to persist.`);
    }

    this.closeModal();
  }
}
