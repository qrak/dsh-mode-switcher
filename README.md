# dsh-mode-switcher

[![ci](https://github.com/qrak/dsh-mode-switcher/actions/workflows/ci.yml/badge.svg)](https://github.com/qrak/dsh-mode-switcher/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Switch **Plan** and **Build** in [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) with `Tab` or a click, and let each mode keep its own **model + reasoning effort**. Set the model once in Plan, once in Build, and the switcher restores the right one on every toggle, `/plan`, `/plan off`, and plan approval. Picking a model in the composer always wins: a saved preset is only applied when the mode changes, never on top of a choice you just made.

The same bundle also carries the host side of plan mode: the plan policy reaches the model as **runtime context** instead of a system-prompt section, so a toggle appends after the cached history instead of rewriting the start of the request, and stale "switched to plan mode" notices never reach the model.


This is an independent, MIT-licensed implementation of the idea popularized by [gaoyinxin/dsh-mode-switcher](https://github.com/gaoyinxin/dsh-mode-switcher). It contains no code or assets from that project.

## Screenshots

**Build** — `🛠️ Build ⇥ Tab`

![Build mode chip in the composer](https://raw.githubusercontent.com/qrak/dsh-mode-switcher/main/docs/build-mode.jpg)

**Plan** — `📋 Plan ⇥ Tab`

![Plan mode chip in the composer](https://raw.githubusercontent.com/qrak/dsh-mode-switcher/main/docs/plan-mode.jpg)

## Why this implementation

- **Persistence that fits each surface.** The Desktop window runs on the stable `dsh-app://app` origin, so presets live in `localStorage` and survive restarts. The browser web UI gets a random `127.0.0.1` port each launch, so the plugin also writes a host-scoped cookie and reads whichever copy is newest.
- **Only plain `Tab`.** `Shift+Tab`, `Ctrl+Tab`, `Alt+Tab` and `Meta+Tab` are left to the application; so are IME composition and auto-repeat.
- **Errors are visible.** If a saved model was removed or an effort level is unsupported, the chip shows a warning, the stale preset is cleared, and the mode still switches.
- **No network, no telemetry, no secrets.** The plugin talks only to the DSH session API and stores a small JSON preset in browser storage.
- **A toggle does not re-read the whole prompt.** The plan policy is delivered as runtime context, which the harness appends after the cached history, so entering or leaving plan mode no longer rewrites the system prompt at the start of the request. On the default `plan-mode` section every toggle costs one full prompt re-read; with this bundle it costs a few hundred tokens.
- **Tested.** The preset logic, cookie parser, keyboard predicate, chip lookup, the mode state machine, the notice filter and the policy context have unit tests, and CI runs them on Node 22 and 24.

## Cache-safe plan mode

DSH's `plan-mode` package renders its guidance as a `plan:policy` **system-prompt section**. That section sits at surface node 0, so entering or leaving plan mode changes the first token of the next request and the provider re-reads the whole prompt — on a long session, the most expensive thing a `Tab` can do.

This bundle moves the text to the **host side**. `index.js` registers the same guidance through `ctx.systemPrompt.context(...)`, which the harness materializes as a user-role snapshot appended after the existing history: the cached prefix survives and only the new snapshot is paid for. The guidance text is the row config `policy` in this bundle's `cordis.patch.yml`; with an empty `policy` no context is registered and the stock section keeps working.

Its `section` cannot simply be cleared — `PlanModeConfig` rejects an empty string — so point it at the bundle's empty prompt variable instead. The section then interpolates to nothing, and `renderPrompt` drops a section that renders empty, so the system prompt stays byte-identical in both modes:

```yaml
- id: plan-mode
  name: '@deepseek-ai/dsh-plan-mode'
  config:
    section: '{{plan_policy}}'
```

The bundle serves `plan_policy` as an always-empty prompt variable, and delivers the real guidance through the runtime-context snapshot; the text is the row config `policy` in this bundle's `cordis.patch.yml`. Leave `policy` empty to keep the stock section instead, but keep `section` pointing at `{{plan_policy}}` only while the bundle is installed — an unregistered variable makes assembly throw.

## Install

**DeepSeek Harness Desktop.** Its profile is `desktop` and Electron manages it, so install from the UI: open **Plugins** in the sidebar (Settings holds only the read-only **Built-in plugins** inventory), choose **Add plugin**, enter `@qrak/dsh-mode-switcher`, confirm **Install**.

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

Released versions are tagged `v<version>` (`v1.0.0` … `v1.0.6`), so `#v1.0.6` pins one exactly.

No build step, no dependencies, nothing to configure after install.

## Usage

1. In **Build**, pick the model and reasoning effort you want for implementation work (for example `high`).
2. Press `Tab` (or click the chip) to enter **Plan** and pick the model/effort for planning (for example `max`).
3. Switch back and forth; each mode is restored automatically, and the chip tooltip shows the saved Plan and Build presets.
4. The presets also apply when the mode changes via `/plan`, `/plan off`, or approving a plan.

The chip replaces the native Plan-only chip, so it is always visible: `🛠️ Build ⇥ Tab` or `📋 Plan ⇥ Tab` (see [Screenshots](#screenshots)).

## Behaviour and limits

- Presets are **global across sessions** and stored in `localStorage` (Desktop `dsh-app://app`) plus the cookie `dsh_mode_switcher_presets_v1` (browser web UI). If both are blocked, they fall back to memory for the page lifetime. Clearing site data resets them.
- The plan policy arrives in the **runtime-context snapshot**, a `<system-reminder>` user message, not in the system prompt. It therefore shows up in the conversation as a context message and stays in history until compaction replaces it; that is what keeps the cache intact.
- The host entry needs the `systemPrompt` seam. A DSH build without it leaves the client half working and the policy to `plan-mode`'s own section.
- **Opening a session does not override its model.** A session adopts whatever model the composer shows into the preset for its current mode, and the preset is applied only when the mode changes. Picking a model, or leaving it on the deployment default, therefore stays put until you press `Tab`.
- Toggle commands are **not echoed into the chat**: the plugin hides the generic `/plan` command rows, so repeated mode switches do not flood the transcript. The chip is the mode indicator.
- DSH saves the selected model as the deployment default as well; after a mode switch, new sessions start with the model of the mode used last. This is host behaviour, not a plugin setting.
- The plugin intercepts `Tab` only while the composer has focus and no completion popup is open. If a future DSH version gives `Tab` a different meaning in the composer, disable the plugin or remove the key listener.
- `Tab` toggles **the composer the caret is in**, resolved from the focused element, not the conversation painted last. With several conversations mounted, a global "last chip" could target the wrong session.
- A second toggle of the same session within `1 s` is ignored, because it would undo the first one and leave a stale "switched to plan mode" notice queued in the chat.
- If the saved model is no longer available, the switch still happens and the warning explains why the model was not restored.

## Compatibility

Built and verified against DSH `0.2.2-rc.3` (Desktop `0.2.2-rc.3`); `engines.dsh` allows `>=0.2.0-rc.1`. It uses the public client surface: `ctx.slots` (`conversation.input.plan`), the `plan` and `modelSelection` projections, `remote.commands.execute`, `remote.session.selectModel`, and `ctx.locale`. The host entry uses `ctx.systemPrompt.context()` and the `agent/pre-step` waterfall. A future DSH release may change these; the plugin is versioned and pinned, and the plain `/plan` command keeps working without it. With no host entry (or an empty `policy`) the bundle is the client half only.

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
