---
name: rosterx-motion
description: Motion design, Taste Skill anti-slop dials, Motion AI physics-based easing, React Bits-inspired vanilla CSS/JS micro-interactions, accessible skeleton shimmer loading contracts, and Android Jetpack Compose motion parity for Project RosterX.
---

# RosterX Motion, Taste & Skeleton Loading System

For UI work, also use [RosterX design and browser QA](../design-taste-frontend/SKILL.md) for hero animation, hover states, scenes and review. RosterX UI and motion rules take precedence over upstream examples.
For React Bits effects, use the [React Bits adapter](../react-bits/SKILL.md) to select a native pattern.

This skill defines the motion craft, visual taste guardrails, micro-interaction patterns, and accessible skeleton shimmer loading standard for **Project RosterX** across vanilla HTML/CSS/JS web surfaces and Android Jetpack Compose parity.

> **Zero-Bloat Mandate:** Do **not** install React, Framer Motion, Tailwind plugins, or npm animation packages into RosterX web assets. Every pattern below runs in pure CSS + lightweight ES modules using existing `--nm-*` design tokens from [`web/css/tokens.css`](../../../web/css/tokens.css).

---

## 1. Taste Skill Calibration Dials (Anti-Slop Guardrails)

Calibrate UI decisions on a `1–10` scale before designing or refactoring any RosterX surface:

| Dial | RosterX NOC Console | User Portal (Mobile) | Intent |
| :--- | :---: | :---: | :--- |
| **`DESIGN_VARIANCE`** | `3` | `4` | Structured operational grid; clean asymmetric hierarchy only where content warrants it. |
| **`MOTION_INTENSITY`** | `5` | `6` | Crisp, tactile, purposeful feedback. Zero distracting loops or gratuitous parallax on data tables. |
| **`VISUAL_DENSITY`** | `7` | `5` | High scannability for 31-day matrices on desktop; generous touch targets (`>= 44px` on `pointer: coarse`) on mobile. |

### Anti-Slop Checklist
- **House Palette First:** Derive tints from `--nm-surface`, `--nm-text`, and the active `--nm-accent` (6 dual-state palettes). Never introduce generic neon-purple or rainbow gradients.
- **No Fake Content Flash:** Never display `"No engineers assigned"`, `"0 Dispatched"`, or empty placeholders while an async fetch is still in flight. Render matching skeleton geometry until the request settles.
- **No Identical Redundant Boxes:** Group related telemetry with hairline dividers and clear typographic weight contrast (`font-mono tabular-nums` for metrics).
- **One Signature Motion per View:** Do not combine bounce entrances, rotating icons, pulsing borders, and sliding cards all at once on the same screen.
- **Verify Both Themes & Viewports:** Every surface must pass visual legibility in Light (`#EEF2F6`), Dark (`#1E293B`), Forced Colors, Desktop (`>= 1024px`), and Mobile (`<= 640px`).

---

## 2. Motion AI — Physics-Based Easing & Timing Tokens

Prefer compositor-only properties (`transform`, `opacity`, `translate`, `scale`) for 60fps UI motion. Use CSS `linear()` springs with `cubic-bezier()` fallbacks inside [`web/css/tokens.css`](../../../web/css/tokens.css):

| Token | Value / Fallback | Best Use |
| :--- | :--- | :--- |
| `--nm-ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | Standard crisp UI entrances, tab fades, drawers, reveal crossfades |
| `--nm-ease-spring` | `linear(...)` damped spring (fallback `cubic-bezier(0.34, 1.56, 0.64, 1)`) | Tactile chip pops, toast entrances, dialog scale-in |
| `--nm-duration-fast` | `150ms` | Hover states, button active press, filter chip toggles |
| `--nm-duration-base` | `240ms` | Content reveal after skeleton resolves, panel switches |
| `--nm-duration-slow` | `360ms` | Modal/dialog entrance, collapsible section expansion |
| `--nm-shimmer-duration` | `1.8s` | Full-panel shimmer sweep (`1.2s` for small cards/pills) |

### Core Craft Rules (Motion AI / Emil Kowalski Principles)
1. **Never bounce `opacity`:** Use damped springs on `transform` / `translate` / `scale`, and plain ease-out on `opacity`.
2. **Interruptible & Fast:** Keep interactive feedback `<= 250ms`. Users checking live shift handoffs should never wait on an animation.
3. **Never globally zero durations:** Do **not** write `* { animation-duration: 0.01ms !important; }`. Instead, gate sweeping animations and transforms inside `@media (prefers-reduced-motion: no-preference)` so final visible states and subtle color feedback remain intact.
4. **Keep Final State Visible:** Reveal animations should settle at `opacity: 1; transform: none;` with `animation-fill-mode: both` so reduced-motion users always see finished content immediately.

---

## 3. React Bits-Inspired Patterns (Pure Vanilla CSS/JS)

| Pattern | RosterX Class / Hook | Implementation Principle |
| :--- | :--- | :--- |
| **Skeleton Shimmer** | `.rx-skeleton`, `.rx-shimmer-bar`, `.rx-shimmer-chip`, `.rx-shimmer-row` | Geometry-matched soft Neumorphic placeholders with 110° fixed-attachment sweep under `prefers-reduced-motion: no-preference`. |
| **Staggered Reveal** | `.rx-reveal` + `--i` index | Subtle `opacity: 0 → 1` + `translateY(6px → 0)` entrance when async data resolves; clamp delay at `calc(min(var(--i, 0), 8) * 30ms)`. |
| **Tactile Press** | `.rx-pressable` | Crisp `:active` scale (`0.97`) + inset shadow shift on buttons, cards, and chips. |
| **Modal Soft Entry** | `@starting-style` + `transition-behavior: allow-discrete` | Smooth top-layer `<dialog>` scale (`0.97 → 1`) and fade without JavaScript timers. |
| **Spotlight Hover Border** | Subtle accent border mix | On hover, tint border with `color-mix(in oklab, var(--nm-accent) 45%, var(--nm-border))` instead of heavy glow halos. |
| **Live Status Dot** | Soft pulse only on live indicators | Use subtle opacity breathing solely on genuine real-time connection indicators, disabled under reduced motion. |

---

## 4. Accessible Skeleton Shimmer Contract (Mandatory)

Every async data container in RosterX follows this contract (aligned with [`web/css/skeleton.css`](../../../web/css/skeleton.css)):

### CSS Tokens (`color-mix(in oklab, ...)`)
```css
--nm-skeleton-tone: color-mix(in oklab, var(--nm-surface) 88%, var(--nm-text));
--nm-skeleton-highlight: color-mix(in oklab, var(--nm-surface) 97%, white);
/* Dark theme tunes highlight slightly stronger for soft Neumorphic depth */
```

### Container & Screen Reader Rules
1. **Mark busy state cleanly:** While loading, set `aria-busy="true"` on the wrapper container (and `inert` on interactive loading regions if controls exist inside).
2. **Hide decorative bars:** Mark skeleton placeholder wrappers with `aria-hidden="true"` so screen readers do not announce empty boxes.
3. **Announce politely outside the busy region:** Place an empty-at-load visually hidden live region outside the `aria-busy` container:
   ```html
   <p id="radarLoadingStatus" class="rx-sr-only" role="status" aria-live="polite"></p>
   ```
   When loading starts/finishes, update its `textContent` (appending `\u00A0` when repeating the same status string so VoiceOver re-announces).
4. **Forced Colors Safety:** Apply `background-color: GrayText` (or `border: 1px solid`) under `@media (forced-colors: active)` on **individual placeholder shapes only**, never on the outer container.
5. **Reduced Motion Fallback:** Define the flat `--nm-skeleton-tone` background unconditionally, and wrap the moving 110° `linear-gradient` shimmer sweep strictly inside `@media (prefers-reduced-motion: no-preference)`.
6. **True Empty State Only After Fetch:** Only render `"No engineers assigned"`, `"No recent audit events"`, or `"No Broadcasts Dispatched Yet"` **after** the API/store promise resolves with an empty dataset.

### Primary Admin Surfaces Using Skeletons
- **Operations Dashboard:** Coverage Radar (`#radarMorningEngineers`, `#radarAfternoonEngineers`, `#radarNightEngineers`, `#radarNoDutyEngineers`, `#radarDateLabel`), Rule Compliance (`#dashRuleAuditContainer`), Operational Audit Stream (`#dashboardAuditStreamContainer`).
- **Diagnostics Telemetry:** `#telemetryUptime`, `#telemetryPing`, `#telemetryTotalUsers`, `#telemetryActive24h`, `#telemetryMemory`.
- **Roster Matrix:** `#rosterTableBody` on initial load and period/month switches.
- **Team Directory:** `#tabTeamDirectoryList`.
- **Recovery Snapshots:** `#recoverySnapshotsLoading` and `#recoveryPreviewLoading`.
- **Operations Hub Controllers:** `AdminLeaveController` pending/audit queue, `LeaveController` team approved leaves, `CredentialTrackerController` card list & audit logs modal, `broadcastController` dispatch history.

---

## 5. Android Jetpack Compose Parity Mapping

When mirroring RosterX web motion & loading states in Kotlin/Compose:

| Web Pattern (`rosterx-motion`) | Android Jetpack Compose Equivalent |
| :--- | :--- |
| `--nm-ease-spring` | `spring(dampingRatio = 0.78f, stiffness = Spring.StiffnessMediumLow)` |
| `--nm-ease-out` (`240ms`) | `tween(durationMillis = 240, easing = FastOutSlowInEasing)` |
| `.rx-shimmer-bar` (`1.8s` sweep) | `rememberInfiniteTransition` + `Brush.linearGradient` anchored to `NeumorphicTokens` surface/highlight |
| `.rx-reveal` crossfade | `AnimatedContent` / `Crossfade(animationSpec = tween(240))` |
| `.rx-pressable` scale (`0.97`) | `animateFloatAsState(if (pressed) 0.97f else 1f, spring(...))` |
| `prefers-reduced-motion` | Check `LocalAccessibilityManager` / system animator duration scale (`ValueAnimator.areAnimatorsEnabled()`) |

---

## 6. Zero-PII & Naming Hygiene
- Use synthetic placeholder labels (`Team Member`, `member_a`) in any skill examples or test fixtures.
- Never reference deprecated tunnel URLs or expose internal agent nicknames in user-facing loading copy.
