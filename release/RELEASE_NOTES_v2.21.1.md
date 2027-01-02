# RosterX v2.21.1 · Build 280

## Highlights
- **Fluid Glowing Trend Chart (No Resting Dots)**
  - Upgraded the **Daily Coverage & Rest Trend** chart to monotone cubic Hermite splines for silky, fluid curves without false overshoots.
  - Removed all resting dots from the Day Coverage curve (hover crosshair indicator dots remain active on pointer move).
  - Slimmed strokes to **`1.75px`** (Day Coverage, Emerald/Amber/Red status gradient) and **`1.5px`** (Off / Leave / SW\*, Orange `#f97316`).
  - Added adaptive dual-layer SVG glow (`filterUnits="userSpaceOnUse"` to avoid flat-segment clipping): subtle colored halo in Light mode, richer luminous bloom in Dark mode.
  - Added one-time left-to-right liquid draw-in (`pathLength="1"`, `760ms` ease-out) and staggered area fade-in that replay when switching `7d | 14d | Month`, changing months, or receiving new shift data (skipped on identical polling responses, disabled under `prefers-reduced-motion: reduce`).
  - Widened right chart padding (`padR: 32`) so the final date label (`31 JAN`) sits cleanly clear of the right edge.
