// Copied from web/js/modalGuard.js for /v2/ isolated preview.
/**
 * RosterX — Global Modal Scroll & Focus Guard (modalGuard.js)
 *
 * Automatically prevents background page scrolling, wheel/touch scroll chaining,
 * and keyboard focus leaks across ALL modals (both Tailwind `fixed inset-0` div
 * modals and native `<dialog>` elements) without mutating `html`/`body` overflow
 * (zero scrollbar layout shift, preserves `position: sticky` headers and scroll position).
 */

const MODAL_CANDIDATE_SELECTOR = [
  'dialog[open]',
  '.rx-modal-backdrop',
  'div.fixed.inset-0',
  '[role="dialog"].fixed'
].join(', ');

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

const EXCLUDED_IDS = new Set([
  'toastContainer',
  'toast-container',
  'floatingAiBotWidget',
  'batchShiftActionBar',
  'rxMobileBottomNav',
  'rxDesktopNav'
]);

/**
 * Pure helper: returns true when applying (deltaX, deltaY) on a single scroll container
 * would hit/chain past its scroll boundary (with sub-pixel DPI scaling tolerance).
 */
export function shouldBlockScrollDelta({
  scrollTop = 0,
  scrollHeight = 0,
  clientHeight = 0,
  scrollLeft = 0,
  scrollWidth = 0,
  clientWidth = 0,
  deltaY = 0,
  deltaX = 0
}) {
  const canScrollY = scrollHeight > clientHeight + 2;
  const canScrollX = scrollWidth > clientWidth + 2;
  const absY = Math.abs(deltaY);
  const absX = Math.abs(deltaX);

  if (absY >= absX) {
    if (!canScrollY) return true;
    const atTop = scrollTop <= 0.5;
    const atBottom = scrollTop + clientHeight >= scrollHeight - 1.5;
    if (deltaY < 0 && atTop) return true;
    if (deltaY > 0 && atBottom) return true;
    return false;
  }

  if (!canScrollX) return true;
  const atLeft = scrollLeft <= 0.5;
  const atRight = scrollLeft + clientWidth >= scrollWidth - 1.5;
  if (deltaX < 0 && atLeft) return true;
  if (deltaX > 0 && atRight) return true;
  return false;
}

/**
 * Pure helper: given a chain of ancestor container snapshots ordered innermost -> outermost
 * (stopping strictly inside the active modal), returns true if ANY container can still
 * consume (deltaX, deltaY). When false, the guard prevents default so scroll never leaks
 * to the underlying background page.
 */
export function canAnyContainerScroll(chain, deltaX = 0, deltaY = 0) {
  if (!Array.isArray(chain) || chain.length === 0) return false;
  for (const metrics of chain) {
    if (!metrics) continue;
    if (!shouldBlockScrollDelta({ ...metrics, deltaX, deltaY })) {
      return true;
    }
  }
  return false;
}

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.tagName === 'DIALOG') return Boolean(el.open);
  if (el.classList.contains('hidden')) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  return true;
}

function isViewportOverlayModal(el) {
  if (!el || EXCLUDED_IDS.has(el.id)) return false;
  if (!isElementVisible(el)) return false;
  if (el.tagName === 'DIALOG') {
    try {
      return el.open && el.matches(':modal');
    } catch (_) {
      return Boolean(el.open);
    }
  }
  if (el.classList.contains('rx-modal-backdrop')) return true;
  const style = window.getComputedStyle(el);
  if (style.position !== 'fixed') return false;
  const rect = el.getBoundingClientRect();
  return rect.width >= window.innerWidth * 0.65 && rect.height >= window.innerHeight * 0.65;
}

function getZIndexScore(el) {
  if (el.tagName === 'DIALOG') return 100000;
  const z = parseInt(window.getComputedStyle(el).zIndex, 10);
  return Number.isFinite(z) ? z : 0;
}

function getOpenModals() {
  const candidates = Array.from(document.querySelectorAll(MODAL_CANDIDATE_SELECTOR));
  const open = [];
  const seen = new Set();
  for (const el of candidates) {
    if (seen.has(el)) continue;
    if (isViewportOverlayModal(el)) {
      seen.add(el);
      open.push(el);
    }
  }
  // Sort by effective stacking order so top-most modal wins for nested dialogs
  open.sort((a, b) => {
    const zDiff = getZIndexScore(a) - getZIndexScore(b);
    if (zDiff !== 0) return zDiff;
    const pos = a.compareDocumentPosition(b);
    return (pos & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
  });
  return open;
}

function isScrollableAxis(el, axis) {
  if (!el || el === document.body || el === document.documentElement) return false;
  const style = window.getComputedStyle(el);
  if (axis === 'y') {
    const oy = style.overflowY;
    return (oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 2;
  }
  const ox = style.overflowX;
  return (ox === 'auto' || ox === 'scroll' || ox === 'overlay') && el.scrollWidth > el.clientWidth + 2;
}

/**
 * Walks ALL scrollable ancestors from `target` up through `topModal` (inclusive)
 * and returns true if ANY ancestor can still scroll along the gesture's primary axis.
 */
function canAnyAncestorScrollInModal(target, topModal, deltaX, deltaY) {
  const axis = Math.abs(deltaY) >= Math.abs(deltaX) ? 'y' : 'x';
  const chain = [];
  let curr = target instanceof Element ? target : null;
  while (curr && curr !== document.body) {
    if (
      curr instanceof HTMLTextAreaElement ||
      curr instanceof HTMLSelectElement ||
      isScrollableAxis(curr, axis)
    ) {
      chain.push({
        scrollTop: curr.scrollTop,
        scrollHeight: curr.scrollHeight,
        clientHeight: curr.clientHeight,
        scrollLeft: curr.scrollLeft,
        scrollWidth: curr.scrollWidth,
        clientWidth: curr.clientWidth
      });
    }
    if (curr === topModal) break;
    curr = curr.parentElement;
  }
  return canAnyContainerScroll(chain, deltaX, deltaY);
}

function isFocusableVisible(el) {
  if (!el || el.disabled || el.offsetParent === null) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

export function initGlobalModalGuard() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__rxModalGuardInitialized) return;
  window.__rxModalGuardInitialized = true;

  let activeTopModal = null;
  let lastFocusedEl = null;
  let listenersAttached = false;
  let lastTouchX = 0;
  let lastTouchY = 0;
  const inertedNodes = new Set();

  const restoreInert = () => {
    inertedNodes.forEach((node) => {
      try {
        node.inert = false;
      } catch (_) {}
    });
    inertedNodes.clear();
  };

  const applyBackgroundInert = (topModal) => {
    restoreInert();
    // Native <dialog>.showModal() already marks background inert in top layer
    if (!topModal || topModal.tagName === 'DIALOG') return;

    let branch = topModal;
    while (branch && branch !== document.body && branch.parentElement) {
      const parent = branch.parentElement;
      for (const sibling of parent.children) {
        if (sibling === branch) continue;
        if (EXCLUDED_IDS.has(sibling.id)) continue;
        if (sibling.tagName === 'SCRIPT' || sibling.tagName === 'STYLE') continue;
        if (!sibling.inert) {
          try {
            sibling.inert = true;
            inertedNodes.add(sibling);
          } catch (_) {}
        }
      }
      branch = parent;
    }
  };

  const focusInsideModal = (topModal) => {
    if (!topModal || topModal.tagName === 'DIALOG') return;
    if (topModal.contains(document.activeElement)) return;
    if (!topModal.hasAttribute('tabindex')) {
      topModal.setAttribute('tabindex', '-1');
    }
    try {
      topModal.focus({ preventScroll: true });
    } catch (_) {}
  };

  const onWheel = (e) => {
    if (!activeTopModal) return;
    const target = e.target;
    if (!(target instanceof Node) || !activeTopModal.contains(target)) {
      e.preventDefault();
      return;
    }
    // Normalize Firefox line/page deltaMode into approximate px
    const scale = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? window.innerHeight : 1);
    const deltaX = (e.deltaX || 0) * scale;
    const deltaY = (e.deltaY || 0) * scale;

    if (!canAnyAncestorScrollInModal(target, activeTopModal, deltaX, deltaY)) {
      e.preventDefault();
    }
  };

  const onTouchStart = (e) => {
    if (!e.touches || e.touches.length === 0) return;
    lastTouchX = e.touches[0].clientX;
    lastTouchY = e.touches[0].clientY;
  };

  const onTouchMove = (e) => {
    if (!activeTopModal || !e.touches || e.touches.length === 0) return;
    // Allow pinch-zoom
    if (e.touches.length > 1) return;
    const target = e.target;
    if (!(target instanceof Node) || !activeTopModal.contains(target)) {
      e.preventDefault();
      return;
    }
    // Never interrupt range sliders
    if (target instanceof HTMLInputElement && target.type === 'range') return;

    const curX = e.touches[0].clientX;
    const curY = e.touches[0].clientY;
    // Natural scroll delta sign matches wheel deltaY (swiping up => positive deltaY)
    const deltaX = lastTouchX - curX;
    const deltaY = lastTouchY - curY;
    lastTouchX = curX;
    lastTouchY = curY;

    if (!canAnyAncestorScrollInModal(target, activeTopModal, deltaX, deltaY)) {
      e.preventDefault();
    }
  };

  const onKeyDown = (e) => {
    if (!activeTopModal || e.key !== 'Tab') return;
    // Native <dialog>.showModal() already traps Tab
    if (activeTopModal.tagName === 'DIALOG') return;
    const focusables = Array.from(activeTopModal.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isFocusableVisible);
    if (focusables.length === 0) {
      e.preventDefault();
      focusInsideModal(activeTopModal);
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const current = document.activeElement;
    if (!activeTopModal.contains(current)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus({ preventScroll: true });
      return;
    }
    if (e.shiftKey && (current === first || current === activeTopModal)) {
      e.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!e.shiftKey && current === last) {
      e.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  const attachListeners = () => {
    if (listenersAttached) return;
    listenersAttached = true;
    document.addEventListener('wheel', onWheel, { passive: false, capture: true });
    document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    document.addEventListener('keydown', onKeyDown, { capture: true });
  };

  const detachListeners = () => {
    if (!listenersAttached) return;
    listenersAttached = false;
    document.removeEventListener('wheel', onWheel, { capture: true });
    document.removeEventListener('touchstart', onTouchStart, { capture: true });
    document.removeEventListener('touchmove', onTouchMove, { capture: true });
    document.removeEventListener('keydown', onKeyDown, { capture: true });
  };

  let syncScheduled = false;
  const syncState = () => {
    syncScheduled = false;
    const openModals = getOpenModals();
    const nextTop = openModals.length > 0 ? openModals[openModals.length - 1] : null;

    if (nextTop === activeTopModal) return;

    const wasOpen = Boolean(activeTopModal);
    const isNowOpen = Boolean(nextTop);

    if (!wasOpen && isNowOpen) {
      lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    activeTopModal = nextTop;

    if (isNowOpen) {
      document.documentElement.dataset.modalGuardActive = 'true';
      document.documentElement.classList.add('rx-modal-scroll-active');
      applyBackgroundInert(nextTop);
      attachListeners();
      // Let any opening animation / element display settle one frame before focusing
      requestAnimationFrame(() => {
        if (activeTopModal === nextTop) focusInsideModal(nextTop);
      });
    } else {
      document.documentElement.dataset.modalGuardActive = 'false';
      document.documentElement.classList.remove('rx-modal-scroll-active');
      restoreInert();
      detachListeners();
      if (lastFocusedEl && lastFocusedEl.isConnected) {
        try {
          lastFocusedEl.focus({ preventScroll: true });
        } catch (_) {}
      }
      lastFocusedEl = null;
    }
  };

  const scheduleSync = () => {
    if (syncScheduled) return;
    syncScheduled = true;
    queueMicrotask(syncState);
  };

  const observer = new MutationObserver(scheduleSync);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'open', 'style', 'aria-hidden']
  });

  // Also run once immediately in case a modal starts open
  syncState();
}
