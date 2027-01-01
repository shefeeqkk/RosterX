# RosterX v2.21.0 · Build 279

## Highlights
- **Fixed Desktop Sidebar & Full Bottom Status Card**
  - Switched the desktop sidebar to `position: fixed` with synced content margins so it stays pinned during page scroll, tightened vertical spacing, and prevented the **Atlas & API Connected** card and **`Verify Server Status`** button from clipping on shorter (`720px`) laptop screens.
  - Replaced `Run Rule Audit` and `Edit Rules` inside sidebar **`OPERATIONS`** with **`Server Management`**, **`Leave Approvals`**, and **`Server Credential Tracker`**.
- **Daily Coverage Verification & Status-Graded Trend Chart**
  - Changed the **Off / Leave / SW\*** curve and pill to **Orange** (`#f97316`).
  - Upgraded the **Day Coverage** curve with a horizontal SVG gradient colored by daily verification status: **Emerald (OK)** when `NS = 1`, `FS >= 1`, `SS >= 1`, and `FG+G+SG >= 2`; **Amber (Minor)** when `FG+G+SG = 1` or `NS > 1` with core anchors met; **Red (Issue)** when missing `NS`, `FS`, `SS`, or all `FG/G/SG`.
  - Synced the **Compliance %** KPI ring, **Rule Alerts** KPI, sidebar badge, tooltip status badge, and legend counts to this daily verification check.
- **Dedicated `Users` & Devices Panel + Real Version Telemetry**
  - Added a top-level **`Users`** tab in the desktop sidebar (and a **`Users & Devices`** card inside `More Hub` on mobile) matching the clean table layout with platform pills (`All platforms | Android | iOS | PWA | Web`), **Role** dropdown, **`Older versions only`** filter, live search, **`Export Excel`** (CSV), row selection, and **`Email outdated users`** / envelope icon actions that prefill **Broadcast Console** with the Email channel enabled.
  - Enriched `server.py` (`user_devices` collection + `GET /api/telemetry/users` returning `latest_version` and `users_devices`), CORS headers, web client headers (`atlasService.js`), and Android `X-App-Version` / `X-Client-Platform` headers (`HostSelectionInterceptor.kt`).
