# dsh-mode-switcher

[![ci](https://github.com/qrak/dsh-mode-switcher/actions/workflows/ci.yml/badge.svg)](https://github.com/qrak/dsh-mode-switcher/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Switch **Plan** and **Build** in [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) with `Tab` or a click, and let each conversation keep its own **model + reasoning effort** per mode. Set the model once in Plan and once in Build in a conversation, and the switcher restores the right one there on every toggle, `/plan`, `/plan off`, and plan approval. Picking a model in the composer always wins: a saved preset is only applied when the mode changes, never on top of a choice you just made.

The bundle also carries a small host hook that removes stale or duplicated "switched to plan mode" notices before the model sees them. Plan-mode guidance itself comes from DSH's stock plan-mode plugin.

This is an independent, MIT-licensed implementation of the idea popularized by [gaoyinxin/dsh-mode-switcher](https://github.com/gaoyinxin/dsh-mode-switcher). It contains no code or assets from that project.

## Screenshots

**Build** — `🛠️ Build ⇥ Tab`

![Build mode chip in the composer](https://raw.githubusercontent.com/qrak/dsh-mode-switcher/main/docs/build-mode.jpg)

**Plan** — `📋 Plan ⇥ Tab`

![Plan mode chip in the composer](https://raw.githubusercontent.com/qrak/dsh-mode-switcher/main/docs/plan-mode.jpg)

## Why this implementation

- **Per-conversation persistence that fits each surface.** Every conversation has its own Plan and Build presets, keyed by its `sessionId`. The Desktop window runs on the stable `dsh-app://app` origin, so they live in `localStorage` and survive restarts. The browser web UI gets a random `127.0.0.1` port each launch, so the plugin also writes one host-scoped cookie per conversation and reads whichever copy is newest.
- **Only plain `Tab` in the composer editor.** `Shift+Tab`, `Ctrl+Tab`, `Alt+Tab` and `Meta+Tab` are left to the application; so are IME composition and auto-repeat. A focused button or selector in the composer keeps normal Tab navigation.
- **Errors are visible.** When `selectModel` rejects a removed model or an unsupported effort, the chip shows a warning and clears only that invalid preset. A newer choice saved in the meantime is left alone.
- **No network, no telemetry, no secrets.** The plugin talks only to the DSH session API and stores a small JSON preset per conversation in browser storage.
- **Plan guidance stays native.** DSH 0.3 owns `plan:policy` and `plan:status` and sends mode changes as incremental system updates. The bundle no longer duplicates the policy in runtime context or registers a prompt variable.
- **Tested.** Preset logic, storage handling, keyboard targeting, the mode state machine, the notice filter and the package manifest have unit tests. CI runs them on Node 22 and 24.

## Plan mode in DSH 0.3

DSH 0.3 keeps the plan policy in its own `plan:policy` section and appends a small `plan:status` update when the mode changes, instead of rebuilding the whole system prompt. That makes the runtime-context workaround from plugin 1.1.0 unnecessary.

Version 1.2.0 therefore does not call `ctx.systemPrompt`, does not accept a `policy` config value, and does not serve the `plan_policy` prompt variable. Its host entry only filters stale `plan-mode` notices in `agent/pre-step`.

### Upgrading from 1.1.0

If you followed the 1.1.0 instructions and any `plan-mode` entry in your profile contains `section: '{{plan_policy}}'`, remove that override (or restore DSH's native plan-mode `section` text) **before** installing 1.2.0. Version 1.2.0 no longer registers `plan_policy`; leaving the placeholder behind makes the plan-mode prompt fail with an unknown variable.

Version 1.2.0 stores presets per conversation. The old global `dsh_mode_switcher_presets_v1` values are no longer read, because they cannot be mapped safely to individual conversations: each conversation starts by adopting its current model for the active mode.

## Install

**DeepSeek Harness Desktop.** Open **Plugins** in the sidebar, choose **Add plugin**, enter `@qrak/dsh-mode-switcher`, and confirm **Install**.

**Any other profile** (web, TUI, your own), from the CLI — `dsh plugin` forwards its arguments to pnpm inside the profile directory:

```bash
dsh plugin --profile <your-profile> add @qrak/dsh-mode-switcher
```

`--profile` may be omitted to use the profile `dsh` boots by default.

Updating: re-run the install with `@latest`, or Install again in the Desktop UI, then **restart DSH** — the running process keeps the loaded plugin code in memory, so a package update alone changes nothing until the app restarts.

To try a change that is not released yet, install from the repository:

```bash
dsh plugin --profile <your-profile> add git+https://github.com/qrak/dsh-mode-switcher.git#main
```

Released versions are tagged `v<version>`; pin one exactly with a tag such as `#v1.1.0`.

No build step, no dependencies, nothing to configure after install.

## Usage

1. In **Build**, pick the model and reasoning effort you want for implementation work (for example `high`).
2. Press `Tab` (or click the chip) to enter **Plan** and pick the model/effort for planning (for example `max`).
3. Switch back and forth; each mode is restored automatically in this conversation, and the chip tooltip shows its saved Plan and Build presets.
4. The presets also apply when the mode changes via `/plan`, `/plan off`, or approving a plan.

The chip occupies the composer's plan seat, so it is always visible: `🛠️ Build ⇥ Tab` or `📋 Plan ⇥ Tab` (see [Screenshots](#screenshots)).

## Behaviour and limits

- Presets are **per conversation**. Each `sessionId` has its own Plan and Build entries stored in `localStorage` under `dsh_mode_switcher_presets_v2:<sessionId>` (Desktop `dsh-app://app`) and in the host-scoped cookie `dsh_mode_switcher_presets_v2_<sessionId>` (browser web UI); the newest copy wins. If both are blocked, each conversation falls back to its own in-memory entry for the page lifetime. Clearing site data resets them. The saved JSON format is `v2`.
- Plan-mode guidance comes from DSH itself; the bundle does not change system-prompt sections. Its host hook only drops stale or duplicate host narrations. If a future DSH release stops delivering `agent/pre-step`, the filter fails open and native plan mode still works.
- **Opening a session does not override its model or another conversation's presets.** A conversation adopts whatever model its composer shows into its own preset for the current mode, and the preset is applied only when the mode changes there. Picking a model, or leaving it on the deployment default, therefore stays put until you press `Tab` in that conversation.
- Toggle commands are **not echoed into the chat**: the plugin hides the generic `/plan` command rows, so repeated mode switches do not flood the transcript. The chip is the mode indicator.
- DSH saves the selected model as the deployment default as well; after a mode switch, new sessions start with the model of the mode used last. This is host behaviour, not a plugin setting.
- The plugin intercepts plain `Tab` only while the composer's actual editable input has focus and no completion popup or listbox is open. A focused button or other control inside the composer keeps normal Tab navigation. If a future DSH version gives `Tab` a different meaning in the editor, disable the plugin or remove the key listener.
- `Tab` toggles **the composer the caret is in**, resolved from the focused element and its nearest `[data-composer-card]`, not the conversation painted last.
- A second toggle of the same session while the first is still in flight is ignored. As soon as it settles, the next toggle is accepted immediately; there is no fixed cooldown.
- If the saved model is no longer available, the switch still happens, the warning explains why the model was not restored, and only that still-current invalid preset is cleared.

## Compatibility

Built and verified against DSH `0.3.0-rc.2`; `engines.dsh` is `^0.3.0-rc.2` (DSH 0.3.x). The client uses the public surface: `ctx.slots` (`conversation.input.plan` and `conversation.chat.commandview`), the `plan` and `modelSelection` projections, `remote.commands.execute`, `remote.session.selectModel`, and `ctx.locale`. The host entry uses only the `agent/pre-step` waterfall. Version 1.2.0 drops the 1.1.0 `systemPrompt` integration and does not support DSH 0.2.x.

## Development

```bash
npm run check   # node --check for every entry point
npm test        # node:test, no dependencies
```

The repository has no build step and no runtime dependencies.

## Prior art

The Tab toggle and per-mode model memory were popularized by [gaoyinxin/dsh-mode-switcher](https://github.com/gaoyinxin/dsh-mode-switcher). This repository is an independent implementation under the MIT license; it does not include that project's source, icon, or screenshots.

## License

[MIT](LICENSE) © 2026 qrak
