# Project RosterX — Cross-Platform Parity Specification

> **Source of Truth:** Android Jetpack Compose (`AdminMainScreen.kt`, `EngineerPortalScreen.kt`, `Theme.kt`) & Web UI v2 (`web/v2/css/tokens.css`, `web/v2/js/config.js`, `web/v2/js/dateUtils.js`)
> **Current Server Version:** `2.18.0` (Web UI v2 full legacy parity under `/v2/`)

---

## 1. Unified Architecture Alignment

### A. Admin Operations Console (Desktop Sidebar + Mobile 5-Tab Bottom Dock):
| Tab # | Web Tab ID | Android Destination | Icon (Phosphor) | Label | Purpose |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | `dashboard` | `AdminDashboardTab` | `ph-gauge` | Overview | 5-KPI Strip, Hero Spline Coverage & Swap Trend (`Day/Week/Month/Year`), Shift Distribution Matrix, Coverage Radar, Rule Compliance & Audit Stream |
| **2** | `team` | `ManageTeamTab` | `ph-users-three` | Register & Team | Member directory, lifecycle status filter, Add/Edit/Delete modal, Credential Tracker shortcut |
| **3** | `matrix` | `MonthRostersTab` | `ph-table` | Roster Matrix | 31-day shift grid with sticky member column, shift filter chips, inline override modal, snapshots, XLSX export, full-screen landscape mode |
| **4** | `broadcast` | `NotificationsTab` | `ph-megaphone` | Broadcast Console | Multi-channel broadcast dispatch (In-App, FCM Push, Email), templates, dispatch history |
| **5** | `diagnostics` | `ServerManagementTab` | `ph-dots-three-circle` | More & Diagnostics | Leave Requests queue (with live pending badge + FCM push on approve/reject), Read-Only Swaps Ledger, Credential Tracker, My Team, Constraints, Live Server Logs & Telemetry |

Sidebar `OPERATIONS` shortcuts on desktop (and slide-over drawer on mobile) keep `Leave Requests`, `AI Studio`, `Constraints`, `Swaps Ledger` (read-only), `Credential Tracker`, `My Team`, `Export XLSX`, and `Settings` one tap away.

### B. Engineer & Manager User Portal (Role-Adaptive 5-Tab Navigation):
| Tab # | Engineer Tab ID | Manager Tab ID | Icon | Label | Purpose |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | `dashboard` | `dashboard` | `ph-squares-four` | Dashboard | Live IST current/next shift status, quick links, recent alerts |
| **2** | `team_shifts` | `team_shifts` | `ph-users-three` | Team Shifts | Today's active team shifts (IST) |
| **3** | `my_calendar` | `broadcast` | `ph-calendar-blank` / `ph-megaphone` | Calendar / Broadcast | Personal shift calendar (Engineers) or Broadcast dispatch & feed (Managers) |
| **4** | `month_roster` | `month_roster` | `ph-grid-four` | Roster | Read-only 31-day monthly roster grid with full-screen landscape toggle |
| **5** | `more` | `more` | `ph-dots-three` | More | Leave Requests (with pending badge + FCM push to admins on submit), Read-Only Swaps Ledger, Credential Tracker, My Team, Preferences |

*(Note: Tapping the bottom dock is primary navigation; optional edge-safe swipe tab switching is opt-in under Preferences and disabled on the horizontal Roster Matrix).*

---

## 2. Design Tokens — Web UI v2 (Zero Neumorphism)

Web UI v2 replaces legacy neumorphic shadows with a crisp flat-elevated SaaS telemetry system (Light default + Dark mode), verified **32/32 WCAG AA (>= 4.5:1)**:

| Token | Light Mode | Dark Mode | Purpose |
| :--- | :--- | :--- | :--- |
| `--rx-canvas` | `#F4F6FB` | `#0B1120` | Application background |
| `--rx-surface` | `#FFFFFF` | `#111827` | Cards & panels (`1px solid var(--rx-border)`) |
| `--rx-border` | `#E5E9F2` | `#1F2A3E` | Hairline borders |
| `--rx-text` | `#0F172A` | `#F1F5F9` | Primary text |
| `--rx-text-muted` | `#475569` | `#94A3B8` | Secondary labels & subtitles |
| `--rx-primary` | `#4F46E5` | `#6366F1` | Brand Indigo/Violet accent |
| `--rx-primary-text` | `#4338CA` | `#A5B4FC` | AA-safe accent text |
| `--rx-success` | `#047857` | `#34D399` | Compliance / active / healthy |
| `--rx-warning` | `#B45309` | `#FBBF24` | Pending / warnings |
| `--rx-info` | `#0369A1` | `#38BDF8` | Export / info |
| `--rx-danger` | `#BE123C` | `#FDA4AF` | Violations / alerts / night |

Shift codes (`FS`, `FG`, `G`, `SG`, `SS`, `NS`, `OFF`, `L`, `SW*`) use modernized soft-tinted pastel pills with high-contrast text in both themes.

*(Legacy Android Compose `NeumorphicTokens.kt` remains the current mobile source of truth until a coordinated Android Material 3 / Indigo elevation refresh is scheduled.)*

---

## 3. API, Privacy & Push Notification Contracts

- **Public Health Probe (`GET /api/health`):** Returns strictly `{"status": "ok"}` with zero host, cluster, database, or version leakage. Used by the `/v2/login.html` brand panel.
- **Leave Request FCM Pushes (`send_fcm_push`):**
  - On `POST /api/leave/apply`: collects FCM tokens across Admin/Manager roles (case-insensitive) and sends a push alert.
  - On `POST /api/leave/admin-action` (approve swap / approve leave / reject / revoke): looks up the applicant's FCM tokens (with case-insensitive username fallback) and dispatches a targeted push alert.
- **Token-Only Remember Me:** Persists only `rosterx_auth_token` in `localStorage` when Remember Me is checked (`sessionStorage` when unchecked); user profile metadata is rehydrated from `GET /api/auth/me`.
- **Zero Fake Data:** Charts display `"Not enough data yet"` when fewer than 2 real points exist (never zero-padded).

---

## 4. Dynamic Date Engine & Timezone Rule

- **Universal Anchor:** `Asia/Kolkata` (IST, UTC+5:30) via `dateUtils.js`.
- Zero hardcoded month arrays. Default period opens to the current IST month (`YYYY-MM`).

---

## 5. Service Worker Isolation & Cutover Replacement Plan

During preview:
- Web UI v2 lives under `web/v2/` with single base-path constant `BASE_PATH` in `web/v2/js/config.js`.
- `web/v2/sw.js` uses cache name `rosterx-v2-static-1.0.0` and scope `/v2/` (`Service-Worker-Allowed: /v2/` header in `server.py`).
- Precaches **static assets only** (42 verified paths including vendored fonts, icons, Chart.js, Motion, ExcelJS). Explicitly bypasses `/api/*`, `/.well-known/*`, `/open*`, and any request carrying an `Authorization` header.

At final cutover (only after user sign-off):
1. Move `web/v2/*` into `web/` (removing legacy `neumorphic.css`, Tailwind CDN script, and old HTML pages).
2. Update `sw.js` `CACHE_NAME` to match the bumped semantic version, change precache paths and `manifest.webmanifest` `start_url`/`scope` from `/v2/` to `/`.
3. Keep `sw.js` `activate` handler clearing both old `rosterx-pwa-*` and `rosterx-v2-*` caches so existing installed PWAs seamlessly transition to the new shell without stale files.
4. Bump `SERVER_VERSION` in `server.py` and `versionName` / `versionCode` in `android/app/build.gradle.kts`.
