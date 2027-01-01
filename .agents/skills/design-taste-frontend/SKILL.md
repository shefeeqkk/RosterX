---
name: design-taste-frontend
description: Use with rosterx-ui and rosterx-motion to design, polish or review RosterX web and Compose dashboards, welcome screens, hero animations, tactile hover and press effects, creative scenes, responsive layouts and browser performance.
---

# RosterX frontend design and QA

Read [UI](../rosterx-ui/SKILL.md) and [motion](../rosterx-motion/SKILL.md) first. Their contracts override all imported examples. Identify the role, primary decision and surface before selecting a pattern. Keep the existing palette, typography, Neumorphic depth, standard and festive marks, IST date helpers, role checks, loading states and business behavior. Never wire these files into production, service worker caches or Android resources. Translate selected ideas to existing CSS tokens, semantic HTML and vanilla JS or native Compose.

## Operational surfaces

- On the engineer dashboard prioritize the active shift, next start and rest date. Keep time digits stable with tabular numerals. Show dates alongside cross-midnight times and distinguish pending data from OFF. Preserve focus and scroll during refresh.
- On manager and admin screens align column headings with values and keep period, filter and action context visible. Use existing type sizes, weights and spacing to group status, evidence and actions. Convey severity with text or icons as well as color. Test long names and dense rows. Allow labeled table scrolling inside its region only.
- Use [cards](references/cards.md), [system](references/system.md) and [copy](references/copy.md) selectively. Keep compact multi-panel layouts. Skip full-screen section quotas, photography, randomized effects, mandatory entrances and the upstream marketing gate. Never animate live rows, repeat entrances on polling or cover a time-critical action.

## Motion recipes

For free component inspiration and native equivalents, consult [React Bits for RosterX](../react-bits/SKILL.md).

Open [the handover example](welcome.html) locally from the checkout. Try Tab, Enter, hover, press and reduced motion. It uses [the actual tokens](../../../web/css/tokens.css). Choose only patterns that explain a transition or affordance.

1. **Hero entrance** on login, onboarding or a feature introduction. Adapt [headline arrives](assets/moments/headline-arrives/demo.html) and [moments](references/moments.md) to a single 320 ms ease-out, 8 px rise on the heading. Keep the form immediately usable. In Compose use a one-time fade and small vertical offset keyed to screen entry, never recomposition.
2. **Hover and press** on clickable cards and buttons. See [motion](references/motion.md) and [examples](assets/motion/demo.html). For a fine hover pointer raise 2 px over 140 ms. Inset on press and restore on release or cancel. Pair with a visible focus ring and native keyboard activation. Leave static cards and disabled controls still. Provide 44 px web and 48 dp Compose targets. Use InteractionSource and native focus/press indications on Android.
3. **Creative scene** on a welcome or feature tour. In the example a dot travels from moon to sun once to explain handover. For a scheduling walkthrough adapt [parts assembling](assets/scenes/parts-lock-into-the-whole/demo.html) into calendar cells settling into a week. Consult [scenes](references/scenes.md) and [creative effects](references/effects-creative.md). Limit to one lightweight illustration, reserve space, keep the meaning in text and hide decorative art from assistive technology. Use a vector or Canvas on Android.

Default to the complete static state without JS. Enable transform/opacity only under prefers-reduced-motion no-preference. Respect Android animator scale including zero. Keep focus, press contrast and content when motion is off. Avoid loops, shaders and framework dependencies.

## Browser review from repository root

Use the regression environment with Python Playwright and Chromium. Run both commands on the base and candidate with the same fixture and viewport settings (copy the checker to the base checkout if needed).

    python .agents/skills/design-taste-frontend/check.py /tmp/rosterx-shots
    python -m pytest -q tests/test_portal_tomorrow.py

The checker validates active guide links and JSON, exercises the demo, and captures login, admin, engineer and manager shells at 1280 and 390 px with blocked service workers, synthetic storage, empty API lists and external requests blocked. Review PNGs manually. Missing CDN styles can invalidate layout comparisons. Use local pinned equivalents for a styled pass before signing off. The regression fixture exercises populated, unpublished and overnight shifts. Extend its intercepted responses for the specific changed workflow. Never capture employee records.

Compare light/dark and system themes, 320/768 px, 200% zoom, touch, keyboard order, modal escape and focus return, loading/error/empty states, and TalkBack with large fonts on Compose. Check 4.5:1 text contrast and 3:1 large text and controls. Inspect clipping, page overflow and layout jumps. Record screenshots and unresolved issues by role.

Treat printed DOM timings and request counts as diagnostics. For an isolated static example with Node 22+ and Chrome, run the optional [performance check](references/perf.md) from a disposable checkout with no private files.

    node .agents/skills/design-taste-frontend/scripts/perf.mjs .agents/skills/design-taste-frontend/welcome.html --root . --runs 3

Compare median paint, layout shift, bytes and long tasks with baseline. Trace scrolling and repeat updates for dropped frames. Report missing assets, device coverage and regressions separately.

## Source and boundaries

[TasteSkill 2.5.1](https://github.com/shefeeqkk/PR-Dashboard/tree/582c0d4399c475f97abafd69aa22da5714944a79/.agents/skills/design-taste-frontend) is preserved in assets, library, references, scripts and [TASTE.md](TASTE.md) (original SKILL.md). These are optional reference materials. Its Stop hook is inactive. Do not run scaffold, download or gate commands automatically. Preserve embedded credits and verify rights before publishing any sample media. Keep the adapter, example and checker separate when updating the upstream snapshot.
