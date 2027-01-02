/**
 * RosterX — Inline Options Command Search Controller (commandSearch.js)
 *
 * Replaces the old dashboard engineer filter on the topbar/mobile search bars
 * with a fast, glow-free inline command dropdown across Pages, Operations, and
 * Tools & Settings. Includes full anti-autofill hardening so browsers never
 * inject saved usernames/passwords into the command bar.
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

const CATEGORY_ORDER = ['Pages', 'Operations', 'Tools & Settings'];

export class CommandSearchController {
  /**
   * @param {Object} opts
   * @param {Array<{wrap: HTMLElement, input: HTMLInputElement, clearBtn?: HTMLElement, kbdHint?: HTMLElement}>} opts.bindings
   * @param {Array<{id: string, label: string, description: string, category: string, icon: string, keywords?: string[], run: () => void}>} opts.commands
   */
  constructor({ bindings = [], commands = [] } = {}) {
    this.bindings = bindings.filter(b => b && b.wrap && b.input);
    this.commands = Array.isArray(commands) ? commands : [];
    this.activeBinding = null;
    this.dropdownEl = null;
    this.filtered = [];
    this.activeIndex = -1;
    this.isOpen = false;
    this._onDocClick = (e) => this.handleDocumentClick(e);
    this._onDocKey = (e) => this.handleGlobalShortcut(e);
    this.mount();
  }

  hardenAntiAutofill(input) {
    if (!input) return;
    // Start readonly to block Edge/Chrome password manager heuristics on initial paint
    input.setAttribute('readonly', 'readonly');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocapitalize', 'none');
    input.setAttribute('spellcheck', 'false');
    input.setAttribute('data-lpignore', 'true');
    input.setAttribute('data-1p-ignore', 'true');
    input.setAttribute('data-form-type', 'other');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', 'rxCmdSearchDropdown');

    const unlock = () => {
      if (input.hasAttribute('readonly')) {
        input.removeAttribute('readonly');
      }
    };
    input.addEventListener('pointerdown', unlock);
    input.addEventListener('focus', unlock);
    input.addEventListener('keydown', unlock);
    input.addEventListener('blur', () => {
      // Re-arm readonly when empty so browsers never backfill after blur
      if (!input.value) {
        input.setAttribute('readonly', 'readonly');
      }
    });
  }

  mount() {
    if (!this.bindings.length) return;

    this.bindings.forEach((b) => {
      this.hardenAntiAutofill(b.input);

      b.input.addEventListener('focus', () => {
        this.openFor(b);
      });

      b.input.addEventListener('input', () => {
        const val = String(b.input.value || '');
        this.syncInputs(val, b.input);
        if (!this.isOpen || this.activeBinding !== b) {
          this.openFor(b);
        } else {
          this.renderList(val);
        }
      });

      b.input.addEventListener('keydown', (e) => {
        this.handleInputKeydown(e, b);
      });

      b.clearBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.syncInputs('');
        b.input.focus();
        this.openFor(b);
      });
    });

    document.addEventListener('click', this._onDocClick);
    document.addEventListener('keydown', this._onDocKey);
  }

  destroy() {
    document.removeEventListener('click', this._onDocClick);
    document.removeEventListener('keydown', this._onDocKey);
    this.dropdownEl?.remove();
    this.dropdownEl = null;
  }

  syncInputs(value, sourceInput = null) {
    const val = String(value || '');
    this.bindings.forEach((b) => {
      if (b.input !== sourceInput && b.input.value !== val) {
        b.input.value = val;
      }
      b.clearBtn?.classList.toggle('hidden', !val);
      b.kbdHint?.classList.toggle('hidden', Boolean(val));
    });
  }

  ensureDropdown(wrap) {
    if (!this.dropdownEl) {
      const el = document.createElement('div');
      el.id = 'rxCmdSearchDropdown';
      el.className = 'rx-cmd-dropdown';
      el.setAttribute('role', 'listbox');
      el.setAttribute('aria-label', 'RosterX options and quick actions');
      el.addEventListener('mousedown', (e) => {
        // Prevent input blur before click registers on an option
        e.preventDefault();
      });
      this.dropdownEl = el;
    }
    if (this.dropdownEl.parentElement !== wrap) {
      wrap.appendChild(this.dropdownEl);
    }
  }

  filterCommands(rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return [...this.commands];
    const terms = q.split(/\s+/).filter(Boolean);
    return this.commands
      .map((cmd) => {
        const label = String(cmd.label || '').toLowerCase();
        const desc = String(cmd.description || '').toLowerCase();
        const cat = String(cmd.category || '').toLowerCase();
        const kws = Array.isArray(cmd.keywords) ? cmd.keywords.join(' ').toLowerCase() : '';
        const hay = `${label} ${desc} ${cat} ${kws}`;
        if (!terms.every(t => hay.includes(t))) return null;
        let score = 0;
        if (label === q) score += 100;
        else if (label.startsWith(q)) score += 60;
        else if (label.includes(q)) score += 35;
        if (kws.includes(q)) score += 15;
        return { cmd, score };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .map(x => x.cmd);
  }

  openFor(binding) {
    if (!binding?.wrap || !binding?.input) return;
    this.activeBinding = binding;
    this.isOpen = true;
    this.ensureDropdown(binding.wrap);
    this.bindings.forEach((b) => {
      b.input.setAttribute('aria-expanded', b === binding ? 'true' : 'false');
    });
    this.renderList(binding.input.value);
    this.dropdownEl.classList.add('is-open');
  }

  close({ restoreBlur = false } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.activeIndex = -1;
    if (this.dropdownEl) {
      this.dropdownEl.classList.remove('is-open');
    }
    this.bindings.forEach((b) => {
      b.input.setAttribute('aria-expanded', 'false');
      b.input.removeAttribute('aria-activedescendant');
    });
    if (restoreBlur) {
      this.activeBinding?.input.blur();
    }
  }

  renderList(query) {
    if (!this.dropdownEl) return;
    this.filtered = this.filterCommands(query);
    this.activeIndex = this.filtered.length > 0 ? 0 : -1;

    if (!this.filtered.length) {
      this.dropdownEl.innerHTML = `
        <div class="rx-cmd-empty">
          <i class="ph ph-magnifying-glass" aria-hidden="true"></i>
          <span>No options match “${escapeHtml(String(query || '').trim())}”.</span>
        </div>
      `;
      this.activeBinding?.input.removeAttribute('aria-activedescendant');
      return;
    }

    const groups = new Map();
    CATEGORY_ORDER.forEach(c => groups.set(c, []));
    this.filtered.forEach((cmd) => {
      const cat = cmd.category || 'Tools & Settings';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(cmd);
    });

    let flatIdx = 0;
    const html = [];
    groups.forEach((items, cat) => {
      if (!items.length) return;
      html.push(`<div class="rx-cmd-group" role="group" aria-label="${escapeHtml(cat)}">`);
      html.push(`<div class="rx-cmd-group-label">${escapeHtml(cat)}</div>`);
      items.forEach((cmd) => {
        const idx = flatIdx++;
        const isActive = idx === this.activeIndex;
        html.push(`
          <button
            type="button"
            id="rxCmdOpt_${idx}"
            role="option"
            aria-selected="${isActive ? 'true' : 'false'}"
            class="rx-cmd-item${isActive ? ' is-active' : ''}"
            data-cmd-idx="${idx}"
          >
            <span class="rx-cmd-item-icon" aria-hidden="true"><i class="ph ${escapeHtml(cmd.icon || 'ph-arrow-right')}"></i></span>
            <span class="rx-cmd-item-text">
              <span class="rx-cmd-item-label">${escapeHtml(cmd.label)}</span>
              <span class="rx-cmd-item-desc">${escapeHtml(cmd.description || '')}</span>
            </span>
            <i class="ph ph-arrow-elbow-down-left rx-cmd-item-enter" aria-hidden="true"></i>
          </button>
        `);
      });
      html.push(`</div>`);
    });

    this.dropdownEl.innerHTML = html.join('');
    this.updateActiveOptionDom();

    this.dropdownEl.querySelectorAll('.rx-cmd-item').forEach((btn) => {
      btn.addEventListener('mouseenter', () => {
        const idx = Number(btn.getAttribute('data-cmd-idx'));
        if (!Number.isNaN(idx)) {
          this.activeIndex = idx;
          this.updateActiveOptionDom(false);
        }
      });
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-cmd-idx'));
        this.executeAt(idx);
      });
    });
  }

  updateActiveOptionDom(scrollIntoView = true) {
    if (!this.dropdownEl) return;
    const items = this.dropdownEl.querySelectorAll('.rx-cmd-item');
    items.forEach((el, i) => {
      const active = i === this.activeIndex;
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active && scrollIntoView) {
        el.scrollIntoView({ block: 'nearest' });
      }
    });
    if (this.activeIndex >= 0 && items[this.activeIndex]) {
      this.activeBinding?.input.setAttribute('aria-activedescendant', items[this.activeIndex].id);
    } else {
      this.activeBinding?.input.removeAttribute('aria-activedescendant');
    }
  }

  executeAt(index) {
    const cmd = this.filtered[index];
    if (!cmd) return;
    this.syncInputs('');
    this.close({ restoreBlur: true });
    try {
      if (typeof cmd.run === 'function') cmd.run();
    } catch (err) {
      console.warn('Command search action failed:', cmd.id, err);
    }
  }

  handleInputKeydown(e, binding) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (binding.input.value) {
        this.syncInputs('');
        this.renderList('');
      } else {
        this.close({ restoreBlur: true });
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!this.isOpen) {
        this.openFor(binding);
        return;
      }
      if (this.filtered.length) {
        this.activeIndex = (this.activeIndex + 1) % this.filtered.length;
        this.updateActiveOptionDom();
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!this.isOpen) {
        this.openFor(binding);
        return;
      }
      if (this.filtered.length) {
        this.activeIndex = (this.activeIndex - 1 + this.filtered.length) % this.filtered.length;
        this.updateActiveOptionDom();
      }
      return;
    }

    if (e.key === 'Enter') {
      if (this.isOpen && this.activeIndex >= 0 && this.filtered[this.activeIndex]) {
        e.preventDefault();
        this.executeAt(this.activeIndex);
      }
    }
  }

  handleDocumentClick(e) {
    if (!this.isOpen) return;
    const inside = this.bindings.some(b => b.wrap.contains(e.target));
    if (!inside) {
      this.close();
    }
  }

  handleGlobalShortcut(e) {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      e.preventDefault();
      // Pick the first visible search binding (desktop or mobile)
      const target = this.bindings.find(b => b.wrap.offsetParent !== null) || this.bindings[0];
      if (!target) return;
      target.input.removeAttribute('readonly');
      target.input.focus();
      target.input.select?.();
      this.openFor(target);
    }
  }
}
