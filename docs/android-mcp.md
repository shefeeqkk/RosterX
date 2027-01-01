# Android UI review with Codex

Review [the project configuration](../.codex/config.toml) before trusting this repository. A current [Codex CLI](https://developers.openai.com/codex/mcp/) loads project configuration in trusted projects. Both servers are optional and request tool approval. Starting Codex may download and execute Mobile MCP through npx. Only trust reviewed branches. Avoid unattended approval modes. Neither CI nor the Android app needs these servers.

## Stitch

1. In [Google Stitch](https://stitch.withgoogle.com), open Settings → API Keys. Revoke any key previously pasted in chat and create a replacement. Keep it in a password manager. Do not paste keys into agent prompts, commands, files, Gradle properties or PRs.
2. Use a trusted local terminal on the Codex host. Inject STITCH_API_KEY from a secret manager into the Codex process or run this Bash block from the repository root. Enter the key only at the hidden terminal prompt. The subshell drops the variable on exit. Use a private session without tracing or recording.

```bash
(
  set +x
  IFS= read -r -s -p 'Stitch API key: ' STITCH_API_KEY || exit 1
  printf '\n'
  test -n "$STITCH_API_KEY" || exit 1
  export STITCH_API_KEY
  codex
)
```

3. Trust the reviewed checkout. Run `/mcp` in the new session and check that Stitch connected and advertised tools. Discovery alone may not validate account access. For authenticated verification, ask Codex to call Stitch list_projects once and report only success or the error code. Approve only if you intend to grant access to the project listing. Do not share the results publicly. For 401 or 403 check the key and account permissions, then restart Codex. Never debug by dumping headers or environment variables.

The [Google setup](https://github.com/google-labs-code/stitch-skills/tree/5f0a59a4b58fd4e1eac60b95447bfb8005412902) maps X-Goog-Api-Key to STITCH_API_KEY on https://stitch.googleapis.com/mcp. The variable must be available to the MCP client at runtime. A setup-only cloud secret or a terminal export after startup cannot configure an already running host. Where no secure runtime injection exists, use the local flow above. Environment variables may reach child processes. Use only trusted tools. No extra skill installer is required.

## Mobile MCP

Install Node.js 20+ with npx, Android SDK Platform Tools and Android Emulator on the same machine as Codex. Add platform-tools and emulator to PATH. Start a disposable Android Studio virtual device with synthetic data. Disconnect personal devices. Local use needs no Mobile Next API key.

```sh
adb devices
codex mcp get mobile-mcp
codex mcp get stitch
```

The get commands check configuration only. Restart Codex, open `/mcp` and request only `mobile_list_available_devices`. Confirm the intended emulator appears as online. If the list is empty, check the SDK path and emulator boot state. A hosted workspace cannot see a laptop emulator automatically.

The [official server](https://github.com/mobile-next/mobile-mcp/tree/6c2931587fba1ac44c46d5b8bdf11419cd645998) is pinned to @mobilenext/mobile-mcp 1.0.25 with telemetry disabled. The allowlist also permits mobile_list_elements_on_screen and mobile_take_screenshot after approval. Screen contents enter the agent context. Inspect only explicitly authorized synthetic screens. Avoid remote fleet offers, personal phones, uploads and production data.

## Example review

Ask Stitch for an Android handover concept using fictional shifts and the existing Neumorphic palette. Approve only the intended design operation. Apply [UI](../.agents/skills/rosterx-ui/SKILL.md) and [motion](../.agents/skills/rosterx-motion/SKILL.md) rules when translating it to Compose. Open the local debug screen manually. Select the emulator explicitly and compare element labels, reading order, text scaling, dark theme and reduced motion. Keep screen captures out of source control.
