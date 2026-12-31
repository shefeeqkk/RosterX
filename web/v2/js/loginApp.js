/**
 * RosterX Web UI v2 — Login Page Controller (/v2/login.html)
 *
 * Security Requirements:
 * - Brand panel status card uses ONLY public GET /api/health (up/down only; zero host, DB, or version names).
 * - "Remember Me" stores ONLY the JWT auth token (zero passwords persisted).
 */

import { checkPublicHealth } from './api.js';
import { getAuthToken, fetchCurrentUser, login, requestPasswordResetOtp, resetPassword, roleHomeUrl } from './auth.js';
import { initTheme } from './theme.js';
import { ensureManifestLink, registerV2ServiceWorker, showToast } from './ui.js';

ensureManifestLink();
initTheme();
registerV2ServiceWorker();

const yearEl = document.getElementById('copyrightYear');
if (yearEl) yearEl.textContent = String(new Date().getFullYear());

// If already signed in with a valid token, redirect straight to role home
(async () => {
  if (getAuthToken()) {
    const user = await fetchCurrentUser();
    if (user) {
      window.location.replace(roleHomeUrl(user));
      return;
    }
  }
})();

// Minimal public up/down health probe ONLY (never /api/server-info)
async function refreshHealthBadge() {
  const dot = document.getElementById('loginHealthDot');
  const pill = document.getElementById('loginHealthText');
  const desc = document.getElementById('loginHealthDesc');
  if (!dot || !pill || !desc) return;
  pill.textContent = 'Checking…';
  const up = await checkPublicHealth();
  if (up) {
    dot.className = 'rx-status-dot is-live';
    pill.textContent = 'Service Available';
    desc.textContent = 'Public health check responded normally.';
  } else {
    dot.className = 'rx-status-dot is-offline';
    pill.textContent = 'Unavailable';
    desc.textContent = 'Could not reach the service right now. Please try again shortly.';
  }
}
refreshHealthBadge();
document.getElementById('btnCheckHealth')?.addEventListener('click', refreshHealthBadge);

// Show logout / expired notices cleanly
const params = new URLSearchParams(window.location.search);
const alertEl = document.getElementById('loginAlert');
const alertText = document.getElementById('loginAlertText');
function showAlert(msg, type = 'error') {
  if (!alertEl || !alertText) return;
  alertEl.className = `rx-alert is-${type} mb-4`;
  alertText.textContent = msg;
}
if (params.get('logout') === '1') showAlert('You have been signed out safely.', 'info');
else if (params.get('session_expired') === '1') showAlert('Your session expired. Please sign in again.', 'warning');

// Password visibility toggle
const passInput = document.getElementById('passwordInput');
document.getElementById('togglePassword')?.addEventListener('click', () => {
  if (!passInput) return;
  const hidden = passInput.type === 'password';
  passInput.type = hidden ? 'text' : 'password';
  const icon = document.getElementById('eyeIcon');
  if (icon) icon.className = hidden ? 'ph ph-eye-slash' : 'ph ph-eye';
});

// Login submit
document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btnSubmit');
  const btnText = document.getElementById('btnText');
  const idVal = document.getElementById('usernameInput').value;
  const passVal = passInput.value;
  const remember = Boolean(document.getElementById('rememberMe')?.checked);

  btn.disabled = true;
  if (btnText) btnText.textContent = 'Signing in…';
  alertEl?.classList.add('hidden');

  const res = await login(idVal, passVal, remember);
  btn.disabled = false;
  if (btnText) btnText.textContent = 'Sign In to Dashboard';

  if (res.success && res.user) {
    const hash = window.location.hash || '';
    window.location.href = `${roleHomeUrl(res.user)}${hash}`;
  } else {
    showAlert(res.error || 'Invalid credentials.', 'error');
  }
});

// Forgot password OTP flow
const forgotModal = document.getElementById('forgotPasswordModal');
const step1 = document.getElementById('otpStep1');
const step2 = document.getElementById('otpStep2');
const otpAlert = document.getElementById('otpAlert');
const otpAlertText = document.getElementById('otpAlertText');
function showOtpAlert(msg, type = 'error') {
  otpAlert.className = `rx-alert is-${type} mb-3`;
  otpAlertText.textContent = msg;
}

document.getElementById('btnForgotPass')?.addEventListener('click', () => {
  forgotModal?.classList.remove('hidden');
  step1?.classList.remove('hidden');
  step2?.classList.add('hidden');
  otpAlert?.classList.add('hidden');
});
document.getElementById('btnCloseForgotModal')?.addEventListener('click', () => forgotModal?.classList.add('hidden'));
document.getElementById('btnBackToStep1')?.addEventListener('click', () => {
  step2?.classList.add('hidden');
  step1?.classList.remove('hidden');
});

document.getElementById('btnSendOtp')?.addEventListener('click', async () => {
  const idVal = document.getElementById('resetIdentifierInput').value.trim();
  const res = await requestPasswordResetOtp(idVal);
  if (res.success) {
    showOtpAlert('Verification code sent if the account exists.', 'success');
    step1?.classList.add('hidden');
    step2?.classList.remove('hidden');
  } else {
    showOtpAlert(res.error || res.message || 'Could not send OTP.', 'error');
  }
});

document.getElementById('btnSubmitReset')?.addEventListener('click', async () => {
  const idVal = document.getElementById('resetIdentifierInput').value.trim();
  const otp = document.getElementById('otpInput').value.trim();
  const np = document.getElementById('newPassInput').value;
  const cp = document.getElementById('confirmPassInput').value;
  if (np !== cp) {
    showOtpAlert('Passwords do not match.', 'error');
    return;
  }
  const res = await resetPassword({ identifier: idVal, otp, newPassword: np });
  if (res.success) {
    forgotModal?.classList.add('hidden');
    showToast('Password updated. You can sign in now.', 'success');
  } else {
    showOtpAlert(res.error || res.message || 'Reset failed.', 'error');
  }
});
