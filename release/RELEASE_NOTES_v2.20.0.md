# RosterX v2.20.0 · Build 278

## Highlights
- **Admin Operations Console — Hybrid SaaS-Neumorphic Dashboard Redesign**
  - Introduced a collapsible desktop left sidebar (`248px` expanded / `72px` icon rail, persisted in `localStorage`, auto-compact on `768–1023px` tablets) with grouped `OPERATIONS` quick actions and a pinned **Backend & Atlas Live Status** gradient card (Aurora token glow, live latency, and IST sync timestamp).
  - Streamlined the sticky top action bar with synced live search filtering (Coverage Radar, Engineer Workload Matrix, and Operational Audit Stream), refresh control, 3-state theme toggle, outlined `+ Add Engineer` button, accent gradient `Open Matrix` CTA, and the existing admin profile menu.
  - Added a **5-card KPI summary row** powered by live roster & rule-audit data: *Active Engineers*, *On Duty Today*, *Rule Compliance %* (with animated SVG progress ring), *Rule Alerts* (synced with sidebar badge), and *Night Shift Load*.
  - Added a full-width **Daily Coverage & Rest Trend** inline SVG spline chart (`7d | 14d | Month` toggle, interactive hover crosshair & tooltip, and visually-hidden semantic data table alternative).
  - Added an **Engineer Workload Matrix** (stacked horizontal shift distribution bars per engineer) paired with a **Quick Exports & Snapshots** action card.
  - Preserved all existing features, modals, rules strip controls, `MobileNavShell` bottom dock/landscape rail, backward-compatibility Radar anchors, and all 6 brand palettes across Light, Dark, and System modes.
  - Applied Taste Skill / React Bits-inspired motion patterns in pure CSS + vanilla ES modules (fine-pointer spotlight borders, one-time tabular-numeral CountUp rolls, single heading arrival, tactile press depth, and staggered skeleton reveals), gated under `prefers-reduced-motion`.
  - Fixed the pre-paint palette guard in `web/index.html` to read `rosterx_palette` (with legacy fallback) so selected brand palettes apply without flicker.
