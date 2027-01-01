---
name: react-bits
description: Use for React Bits requests in RosterX, including text reveals, cursor and border feedback, interactive cards, creative backgrounds, microinteractions and performance review. Translate free design ideas to vanilla web and Android Compose.
---

# React Bits for RosterX

Read [RosterX UI](../rosterx-ui/SKILL.md) and [motion](../rosterx-motion/SKILL.md) first. They govern semantics, tokens, branding, behavior and accessibility. Follow [TasteSkill's RosterX workflow](../design-taste-frontend/SKILL.md) for composition and browser QA. Use this skill to choose one interaction that helps the user.

Treat the [official free skill](UPSTREAM.md) and [installation guide](references/installation.md) as reference only. Skip upstream installation, registry downloads and Pro resources. Design an original equivalent using existing CSS, small vanilla ES modules where necessary, and Compose. Keep React, npm packages, third-party animation runtimes and imported examples out of the app.

## Choose a pattern

- [Art direction and text](references/art-direction.md). For a welcome header, borrow the rhythm of SplitText with one 240 ms fade and 6 px rise on the whole heading. Preserve readable text and one accessible name. Use a single Compose Text with animated alpha and translation. Keep timers, counters and roster updates stable.
- [Hover, cursor and border feedback](references/interactions.md). For a clickable shift detail card, try a restrained spotlight border on fine-pointer hover with an accent outline on keyboard focus and inset depth on press. Keep the system cursor. Avoid pointer tracking on dense grids. Use a native link or button, and Compose Surface with focus and press indications.
- [Creative backgrounds](references/backgrounds.md). Suggest an Aurora-style dawn behind a handover introduction with two token-based gradients and an opaque text surface. Use a static Compose Brush on phones. Keep the scene decorative and outside the live roster. See the [handover example](../design-taste-frontend/welcome.html).
- **Component feedback**. For a save button, reserve label width, show pending status, announce the real result once and retain retry on failure. Use a polite status region or Compose liveRegion. Preserve existing request and permission logic.

## Verify the adaptation

Start with the complete static state. Respect reduced motion and Android animator scale zero. Check touch, keyboard, screen reader order, light and dark contrast, narrow widths and interrupted interactions. Compare before and after with the [offline checker](../design-taste-frontend/check.py) and profile the changed screen. Prefer transform and opacity. Stop work offscreen and clean up timers and listeners on navigation. Report the selected effect, fallback, measurements and any untested device.

## Provenance

[Official skill page](https://www.reactbits.dev/get-started/skill) · [Pinned source](https://github.com/DavidHDev/react-bits/tree/9dccc7e0f435e05c78c1464bce375cd37281b7d1/skills/react-bits) · [MIT + Commons Clause](LICENSE.md), © 2026 David Haz.

UPSTREAM.md is the original SKILL.md under a reference filename. Preserve it, the four reference guides and the license together when updating. Do not redistribute components, ports, tools or sounds.
