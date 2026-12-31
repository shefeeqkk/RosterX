// Copied from web/js/loadingButton.js for /v2/ isolated preview.
/**
 * Shared inline button loading helper for RosterX Web Portal.
 * Shows a compact spinning indicator, swaps label to loadingText,
 * disables the button to prevent double-taps, and restores it cleanly in finally.
 */
export function setButtonLoading(btn, isLoading, loadingText = 'Processing...') {
  if (!btn) return;
  if (isLoading) {
    if (!btn.dataset.rxOrigHtml) {
      btn.dataset.rxOrigHtml = btn.innerHTML;
    }
    btn.dataset.rxOrigDisabled = btn.disabled ? '1' : '0';
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.style.opacity = '0.78';
    btn.style.cursor = 'wait';
    btn.innerHTML = `<i class="ph ph-spinner animate-spin" style="display:inline-block;margin-right:6px;"></i>${loadingText}`;
  } else {
    if (btn.dataset.rxOrigHtml !== undefined) {
      btn.innerHTML = btn.dataset.rxOrigHtml;
      delete btn.dataset.rxOrigHtml;
    }
    btn.disabled = btn.dataset.rxOrigDisabled === '1';
    delete btn.dataset.rxOrigDisabled;
    btn.removeAttribute('aria-busy');
    btn.style.opacity = '';
    btn.style.cursor = '';
  }
}

export async function withButtonLoading(btn, asyncFn, loadingText = 'Processing...') {
  if (btn && btn.getAttribute('aria-busy') === 'true') return;
  setButtonLoading(btn, true, loadingText);
  try {
    return await asyncFn();
  } finally {
    setButtonLoading(btn, false);
  }
}

if (typeof window !== 'undefined') {
  window.setButtonLoading = setButtonLoading;
  window.withButtonLoading = withButtonLoading;
}
