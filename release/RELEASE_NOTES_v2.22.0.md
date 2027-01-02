# RosterX v2.22.0 · Build 281

## Highlights
- **Glow-Free Flat Precision UI**: Removed SVG blur glow halos from the Daily Coverage Trend chart, flattened the pinned sidebar status card (removed radial aurora overlay and drift loop), and neutralized colored glow shadows across buttons, pills, FABs, and segmented controls while preserving RosterX's 3-state Light/Dark theme and 6 accent palettes.
- **Deduplicated Users Table & History Popup Modal**: Grouped `/api/telemetry/users` rows to one entry per unique user showing their most recently seen device, a `+N devices` pill, and an `Other outdated` badge when secondary devices run older versions. Filters (platform, outdated-only, search) match across any of a user's devices, and CSV export outputs one row per unique user with combined platforms/devices.
- **User History Backend Endpoint**: Added `GET /api/telemetry/users/<username>/history` returning all recorded devices for the user alongside their latest 50 sanitized chronological audit events with IST timestamps.
- **Accessible 2-Tab History Modal**: Clicking any user row opens a smooth native `<dialog>` popup with **Devices & Versions** and **Activity & Login History** tabs, keyboard/Escape support, focus restoration, shimmer loading, and a quick **Email User** action.
- **Reference-Grade Skeleton Shimmers & Motion**: Added a full-layout Dashboard skeleton shimmer (5 KPI cards + trend chart + split row), Users table row skeletons, and smooth ~200ms fade+lift tab-switch transitions, strictly respecting `prefers-reduced-motion` and real async loading states.
