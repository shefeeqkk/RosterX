/**
 * RosterX Web UI v2 — Isolated Service Worker (/v2/sw.js)
 *
 * Security & Caching Contract:
 * - Precache STATIC assets only (HTML shell, CSS, JS modules, vendored libs, fonts, icons).
 * - NEVER cache /api/* responses, auth tokens, or personal data.
 * - Scoped strictly to /v2/ with its own cache name so legacy root '/' PWA never serves stale v2 files.
 *
 * Cutover Replacement Plan:
 * When promoting /v2/ to '/', bump CACHE_NAME, switch SCOPE/start_url to '/',
 * unregister any legacy '/v2/' registration if desired, and delete caches not matching the new CACHE_NAME.
 */
const CACHE_NAME = 'rosterx-v2-static-1.0.2';
const STATIC_ASSETS = [
  '/v2/manifest.webmanifest',
  '/v2/login.html',
  '/v2/index.html',
  '/v2/user-portal.html',
  '/v2/css/tokens.css',
  '/v2/css/base.css',
  '/v2/css/layout.css',
  '/v2/css/components.css',
  '/v2/css/motion.css',
  '/v2/css/skeleton.css',
  '/v2/css/legacy-bridge.css',
  '/v2/vendor/inter/inter.css',
  '/v2/vendor/inter/inter-latin-400.woff2',
  '/v2/vendor/inter/inter-latin-500.woff2',
  '/v2/vendor/inter/inter-latin-600.woff2',
  '/v2/vendor/inter/inter-latin-700.woff2',
  '/v2/vendor/phosphor/regular/style.css',
  '/v2/vendor/phosphor/regular/Phosphor.woff2',
  '/v2/vendor/phosphor/fill/style.css',
  '/v2/vendor/phosphor/fill/Phosphor-Fill.woff2',
  '/v2/vendor/chartjs/chart.umd.min.js',
  '/v2/vendor/motion/motion.min.js',
  '/v2/vendor/exceljs/exceljs.min.js',
  '/v2/vendor/xlsx/xlsx-style.bundle.js',
  '/v2/assets/logo.png',
  '/v2/assets/logo-maskable.png',
  '/v2/assets/favicon.png',
  '/v2/assets/bot-3d.png',
  '/v2/assets/bot-3d-cutout.png',
  '/v2/js/config.js',
  '/v2/js/auth.js',
  '/v2/js/api.js',
  '/v2/js/theme.js',
  '/v2/js/ui.js',
  '/v2/js/dateUtils.js',
  '/v2/js/constants.js',
  '/v2/js/otpService.js',
  '/v2/js/pwaHelper.js',
  '/v2/js/loadingButton.js',
  '/v2/js/skeleton.js',
  '/v2/js/swapLedger.js',
  '/v2/js/leaveController.js',
  '/v2/js/credentialTracker.js',
  '/v2/js/myTeamView.js',
  '/v2/js/calendarSync.js',
  '/v2/js/rosterAiAssistant.js',
  '/v2/js/dataHelpers.js',
  '/v2/js/charts.js',
  '/v2/js/tabDashboard.js',
  '/v2/js/tabTeam.js',
  '/v2/js/tabMatrix.js',
  '/v2/js/tabBroadcast.js',
  '/v2/js/tabMore.js',
  '/v2/js/loginApp.js',
  '/v2/js/adminApp.js',
  '/v2/js/portalApp.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k.startsWith('rosterx-v2-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // STRICT: Never cache API calls, auth endpoints, or anything carrying Authorization header
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/.well-known/') ||
    url.pathname.startsWith('/open') ||
    req.headers.has('Authorization')
  ) {
    return;
  }

  // Only handle static assets under /v2/
  if (!url.pathname.startsWith('/v2/')) return;

  // HTML, JS, CSS: network-first with static cache fallback
  if (
    req.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css')
  ) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok && resp.type === 'basic') {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Fonts & images: cache-first with background refresh
  event.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req)
        .then((resp) => {
          if (resp && resp.ok && resp.type === 'basic') {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => cached);
      return cached || net;
    })
  );
});
