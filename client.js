/**
 * @qrak/dsh-mode-switcher — independent implementation.
 * Tab (unmodified) or the chip toggles Plan/Build; each mode keeps its own
 * model and reasoning preset. The Desktop window runs on the stable
 * dsh-app://app origin, so presets live in localStorage; the http web UI gets
 * a random port each launch, so a host-scoped cookie is the cross-origin copy.
 */
window.__ModuleLoader__.load({
  id: '@qrak/dsh-mode-switcher',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;

    const NS = 'mode-switcher';
    const PRESET_COOKIE_PREFIX = 'dsh_mode_switcher_presets_v2_';
    const PRESET_LOCAL_PREFIX = 'dsh_mode_switcher_presets_v2:';
    const PRESET_MAX_AGE = 34560000;
    const CHIP_CSS = [
      'button[data-mode-switcher] { background: var(--ms-bg); color: var(--ms-fg); outline: none; }',
      'button[data-mode-switcher]:hover:not(:disabled) { background: color-mix(in srgb, var(--ms-bg), var(--ms-fg) 8%); }',
      'button[data-mode-switcher]:focus-visible { box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }',
    ].join('\n');

    const I18N = {
      en: {
        'label.plan': 'Plan',
        'label.build': 'Build',
        'chip.plan.aria': 'Plan mode is on. Press to switch to Build mode (Tab).',
        'chip.build.aria': 'Build mode is on. Press to switch to Plan mode (Tab).',
        'chip.plan.title': 'Plan mode · {model} · Tab or click to switch',
        'chip.build.title': 'Build mode · {model} · Tab or click to switch',
        'chip.noPreset': 'no saved model',
        'chip.presets': 'plan: {plan} · build: {build}',
        'chip.memory': 'presets are kept in memory only (browser storage is unavailable)',
        'error.command': 'Mode switch failed: {message}',
        'error.model': 'Mode switched, but the saved model could not be restored: {message}',
      },
      pl: {
        'label.plan': 'Plan',
        'label.build': 'Build',
        'chip.plan.aria': 'Tryb Plan jest włączony. Naciśnij, aby przełączyć na Build (Tab).',
        'chip.build.aria': 'Tryb Build jest włączony. Naciśnij, aby przełączyć na Plan (Tab).',
        'chip.plan.title': 'Tryb Plan · {model} · Tab lub klik, aby przełączyć',
        'chip.build.title': 'Tryb Build · {model} · Tab lub klik, aby przełączyć',
        'chip.noPreset': 'brak zapisanego modelu',
        'chip.presets': 'plan: {plan} · build: {build}',
        'chip.memory': 'presety są tylko w pamięci (przeglądarka nie pozwala zapisać)',
        'error.command': 'Nie udało się przełączyć trybu: {message}',
        'error.model': 'Tryb przełączony, ale nie udało się przywrócić zapisanego modelu: {message}',
      },
      zh: {
        'label.plan': '计划',
        'label.build': '构建',
        'chip.plan.aria': '计划模式已开启。按此切换到构建模式（Tab）。',
        'chip.build.aria': '构建模式已开启。按此切换到计划模式（Tab）。',
        'chip.plan.title': '计划模式 · {model} · 按 Tab 或点击切换',
        'chip.build.title': '构建模式 · {model} · 按 Tab 或点击切换',
        'chip.noPreset': '尚未保存模型',
        'chip.presets': '计划: {plan} · 构建: {build}',
        'chip.memory': '预设仅保存在内存中（浏览器存储不可用）',
        'error.command': '切换模式失败：{message}',
        'error.model': '模式已切换，但无法恢复已保存的模型：{message}',
      },
    };

    function errorMessage(error) {
      return error instanceof Error ? error.message : String(error);
    }

    function normalizeModel(selection) {
      if (selection === null || typeof selection !== 'object') return null;
      const provider = typeof selection.provider === 'string' ? selection.provider.trim() : '';
      const model = typeof selection.model === 'string' ? selection.model.trim() : '';
      if (provider === '' || model === '') return null;
      const normalized = { provider, model };
      if (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort.trim() !== '') {
        normalized.reasoningEffort = selection.reasoningEffort.trim();
      }
      return normalized;
    }

    function sameModel(a, b) {
      const left = normalizeModel(a);
      const right = normalizeModel(b);
      if (left === null || right === null) return false;
      return left.provider === right.provider &&
        left.model === right.model &&
        (left.reasoningEffort || '') === (right.reasoningEffort || '');
    }

    function emptyPresets() {
      return { plan: null, build: null };
    }

    function storedFrom(raw) {
      if (typeof raw !== 'string' || raw === '') return null;
      let data;
      try {
        data = JSON.parse(raw);
      } catch (_error) {
        return null;
      }
      if (data === null || typeof data !== 'object' || Array.isArray(data) || data.v !== 2) {
        return null;
      }
      return {
        presets: {
          plan: normalizeModel(data.plan),
          build: normalizeModel(data.build),
        },
        savedAt: typeof data.savedAt === 'number' && Number.isFinite(data.savedAt) ? data.savedAt : 0,
      };
    }

    function parsePresets(raw) {
      const stored = storedFrom(raw);
      return stored === null ? emptyPresets() : stored.presets;
    }

    function serializePresets(presets, savedAt = Date.now()) {
      return JSON.stringify({
        v: 2,
        savedAt,
        plan: normalizeModel(presets && presets.plan),
        build: normalizeModel(presets && presets.build),
      });
    }

    function cookieString(name, value) {
      return `${name}=${encodeURIComponent(String(value))}; path=/; max-age=${PRESET_MAX_AGE}; SameSite=Lax`;
    }

    function readCookie(name, cookie) {
      const raw = typeof cookie === 'string'
        ? cookie
        : (typeof document === 'undefined' ? '' : document.cookie);
      const prefix = `${name}=`;
      for (const part of raw.split(';')) {
        const entry = part.trim();
        if (!entry.startsWith(prefix)) continue;
        try {
          return decodeURIComponent(entry.slice(prefix.length));
        } catch (_error) {
          return null;
        }
      }
      return null;
    }

    function cookieName(sessionId) {
      return `${PRESET_COOKIE_PREFIX}${encodeURIComponent(sessionId)}`;
    }

    function localKey(sessionId) {
      return `${PRESET_LOCAL_PREFIX}${sessionId}`;
    }

    function readLocalStored(key) {
      if (typeof localStorage === 'undefined') return null;
      try {
        return storedFrom(localStorage.getItem(key));
      } catch (_error) {
        return null;
      }
    }

    const memoryPresets = new Map();
    let lastSavedAt = 0;

    function memoryState(sessionId) {
      const entry = memoryPresets.get(sessionId);
      if (entry === undefined) return null;
      return { presets: { ...entry.presets }, savedAt: entry.savedAt };
    }

    function readPresetState(sessionId) {
      const candidates = [
        [storedFrom(readCookie(cookieName(sessionId))), 'cookie'],
        [readLocalStored(localKey(sessionId)), 'local'],
        [memoryState(sessionId), 'memory'],
      ];
      let best = null;
      for (const [stored, storage] of candidates) {
        if (stored === null) continue;
        if (best === null || stored.savedAt > best.stored.savedAt) best = { stored, storage };
      }
      if (best !== null) return { presets: best.stored.presets, storage: best.storage };
      return { presets: emptyPresets(), storage: 'memory' };
    }

    function getPresets(sessionId) {
      return readPresetState(sessionId).presets;
    }

    function savePresets(sessionId, presets) {
      const normalized = {
        plan: normalizeModel(presets && presets.plan),
        build: normalizeModel(presets && presets.build),
      };
      const savedAt = Math.max(Date.now(), lastSavedAt + 1);
      lastSavedAt = savedAt;
      memoryPresets.set(sessionId, { presets: normalized, savedAt });
      const raw = serializePresets(normalized, savedAt);
      if (typeof document !== 'undefined') {
        try {
          // shortcut: one host cookie per conversation, move to a server-side store if hundreds of sessions hit browser cookie limits.
          document.cookie = cookieString(cookieName(sessionId), raw);
        } catch (_error) {
          // Some custom schemes reject cookies; localStorage and memory remain.
        }
      }
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(localKey(sessionId), raw);
        } catch (_error) {
          // Quota/privacy modes; memory remains for this page lifetime.
        }
      }
      return normalized;
    }

    function clearPresetIfSame(sessionId, key, failed) {
      const current = getPresets(sessionId);
      if (!sameModel(current[key], failed)) return;
      current[key] = null;
      savePresets(sessionId, current);
    }

    function storageStatus(sessionId) {
      return readPresetState(sessionId).storage;
    }

    function modeKey(isPlan) {
      return isPlan ? 'plan' : 'build';
    }

    function toggleTabAllowed(event, menuOpen) {
      if (!event || event.key !== 'Tab' || event.repeat) return false;
      if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
      if (event.isComposing === true) return false;
      return menuOpen !== true;
    }

    // A preset is applied on a mode change only. Restoring it on the first render of a session
    // overrode the model the user had just picked in the composer, so a session adopts its own
    // model into the preset for its mode instead, and a manual pick always wins.
    function decide(state, observation) {
      const mode = Boolean(observation.mode);
      const model = normalizeModel(observation.model);
      const next = { mode, model: model === null ? state.model : model };
      if (observation.switching === true) return { state: next, action: 'none' };
      if (model === null) return { state: next, action: 'none' };
      if (state.mode === null) return { state: next, action: 'save' };
      if (state.mode !== mode) return { state: next, action: 'restore' };
      if (state.model === null) return { state: next, action: 'save' };
      if (!sameModel(model, state.model)) return { state: next, action: 'save' };
      return { state: next, action: 'none' };
    }

    function translate(t, key, variables) {
      let text;
      if (typeof t === 'function') {
        try {
          text = t(key, variables);
        } catch (_error) {
          text = undefined;
        }
      }
      if (typeof text !== 'string' || text === '' || text === key) text = I18N.en[key] || key;
      if (variables) {
        for (const [name, value] of Object.entries(variables)) {
          text = text.split(`{${name}}`).join(String(value));
        }
      }
      return text;
    }

    const sessionTrackers = new Map();

    function getTracker(sessionId) {
      let tracker = sessionTrackers.get(sessionId);
      if (tracker === undefined) {
        tracker = { state: { mode: null, model: null }, switching: false };
        sessionTrackers.set(sessionId, tracker);
      }
      return tracker;
    }

    async function selectSessionModel(ctx, sessionId, model) {
      const request = { sessionId, provider: model.provider, model: model.model };
      if (model.reasoningEffort) request.reasoningEffort = model.reasoningEffort;
      const result = await ctx.remote.session.selectModel(request);
      if (!result || result.ok !== true) {
        const error = result && result.error;
        const code = error && error.code ? `${error.code}: ` : '';
        const message = error && error.message ? error.message : 'unknown model selection error';
        throw new Error(`${code}${message}`);
      }
      return result.value;
    }

    async function toggleMode(ctx, sessionId, currentPlan, currentSelection) {
      if (!sessionId) return { ok: false, kind: 'command', error: 'no active session' };
      const tracker = getTracker(sessionId);
      // A second press while the first is still in flight would undo it.
      if (tracker.switching) return { ok: false, silent: true, error: '' };

      const current = normalizeModel(currentSelection);
      const targetPlan = !Boolean(currentPlan);
      const sourceKey = modeKey(Boolean(currentPlan));
      const targetKey = modeKey(targetPlan);
      const presets = getPresets(sessionId);

      if (current) {
        presets[sourceKey] = current;
        savePresets(sessionId, presets);
      }
      const target = normalizeModel(presets[targetKey]) || current;
      if (target && !presets[targetKey]) {
        presets[targetKey] = target;
        savePresets(sessionId, presets);
      }

      tracker.switching = true;
      let commandOk = false;
      try {
        const result = await ctx.remote.commands.execute(sessionId, targetPlan ? '/plan' : '/plan off', []);
        if (!result || result.ok !== true || result.value === undefined) {
          const message = result && result.error && result.error.message
            ? result.error.message
            : 'unknown command';
          return { ok: false, kind: 'command', error: message };
        }
        commandOk = true;
        if (target && !sameModel(target, current)) {
          await selectSessionModel(ctx, sessionId, target);
        }
        return { ok: true };
      } catch (error) {
        const message = errorMessage(error);
        if (commandOk) {
          clearPresetIfSame(sessionId, targetKey, target);
          return { ok: false, kind: 'model', error: message };
        }
        return { ok: false, kind: 'command', error: message };
      } finally {
        tracker.switching = false;
      }
    }

    function isComposerElement(element) {
      return element !== null && element !== undefined &&
        typeof element.closest === 'function' &&
        element.closest('[data-composer-input]') !== null;
    }

    function composerMenuOpen() {
      return document.querySelector('[data-composer-overlay] [role="listbox"]') !== null ||
        document.querySelector('[role="listbox"]') !== null;
    }

    // The chip of the composer the caret is in. A module-level "last rendered chip"
    // would follow whichever session painted last, which may not be the one on screen.
    function chipFor(element) {
      if (element === null || element === undefined || typeof element.closest !== 'function') return null;
      const card = element.closest('[data-composer-card]');
      if (card === null || card === undefined) return null;
      return card.querySelector('button[data-mode-switcher]');
    }

    function ModeChip(props) {
      const { sessionId, locked, useProjection, toggleMode: toggle, applyModel, t } = props;
      const plan = useProjection('plan');
      const modelSelection = useProjection('modelSelection');
      const target = plan === undefined ? false : (plan.pending ? !plan.active : plan.active);
      const currentSelection = (modelSelection && (modelSelection.next || modelSelection.lastUsed)) || null;
      const tracker = getTracker(sessionId);

      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      const alive = useRef(true);

      useEffect(() => {
        alive.current = true;
        return () => {
          alive.current = false;
          if (sessionTrackers.get(sessionId) === tracker) sessionTrackers.delete(sessionId);
        };
      }, [sessionId, tracker]);

      const report = (result) => {
        if (!alive.current) return;
        if (result && result.ok === true) {
          setError(null);
          return;
        }
        if (!result || result.ok !== false || result.silent) return;
        setError(translate(t, result.kind === 'model' ? 'error.model' : 'error.command', {
          message: result.error || '',
        }));
      };

      useEffect(() => {
        if (!sessionId || plan === undefined) return;
        const decision = decide(tracker.state, {
          mode: target,
          model: currentSelection,
          switching: tracker.switching,
        });
        tracker.state = decision.state;
        if (decision.action === 'none') return;

        const key = modeKey(decision.state.mode);
        const presets = getPresets(sessionId);
        if (decision.action === 'restore') {
          const saved = normalizeModel(presets[key]);
          if (saved === null) {
            if (decision.state.model) {
              presets[key] = decision.state.model;
              savePresets(sessionId, presets);
            }
            return;
          }
          if (decision.state.model && sameModel(saved, decision.state.model)) return;
          Promise.resolve(applyModel(saved)).catch((failure) => {
            clearPresetIfSame(sessionId, key, saved);
            if (alive.current) {
              setError(translate(t, 'error.model', { message: errorMessage(failure) }));
            }
          });
          return;
        }
        if (decision.action === 'save' && decision.state.model) {
          presets[key] = decision.state.model;
          savePresets(sessionId, presets);
        }
      }, [sessionId, plan, target, currentSelection, applyModel, tracker]);

      const onClick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (busy || locked || !toggle) return;
        setError(null);
        setBusy(true);
        Promise.resolve(toggle(target, currentSelection)).then(
          (result) => report(result),
          (failure) => {
            if (alive.current) {
              setError(translate(t, 'error.command', { message: errorMessage(failure) }));
            }
          },
        ).finally(() => {
          if (alive.current) setBusy(false);
        });
      };

      if (plan === undefined) return null;

      const isPlan = target;
      const disabled = Boolean(locked) || busy;
      const model = normalizeModel(currentSelection);
      const modelText = model === null
        ? translate(t, 'chip.noPreset')
        : `${model.model}${model.reasoningEffort ? ` · ${model.reasoningEffort}` : ''}`;
      const label = translate(t, isPlan ? 'label.plan' : 'label.build');
      const presetState = readPresetState(sessionId);
      const saved = presetState.presets;
      const formatPreset = (model) => model === null
        ? '—'
        : `${model.model}${model.reasoningEffort ? ` · ${model.reasoningEffort}` : ''}`;
      const presetLine = translate(t, 'chip.presets', {
        plan: formatPreset(saved.plan),
        build: formatPreset(saved.build),
      });
      const storageLine = presetState.storage === 'memory' ? translate(t, 'chip.memory') : '';
      const baseTitle = translate(t, isPlan ? 'chip.plan.title' : 'chip.build.title', { model: modelText });
      const title = `${baseTitle}\n${presetLine}${storageLine === '' ? '' : `\n${storageLine}`}`;
      const aria = translate(t, isPlan ? 'chip.plan.aria' : 'chip.build.aria');
      const tone = isPlan
        ? { background: 'var(--dsw-alias-state-warn-tertiary, #fff7e6)', color: 'var(--dsw-alias-state-warn-label, #dd8629)' }
        : { background: 'var(--dsw-alias-state-business-tertiary, #e6f4ff)', color: 'var(--dsw-alias-state-business-primary, #1677ff)' };

      return h('button', {
        type: 'button',
        'data-mode-switcher': isPlan ? 'plan' : 'build',
        'aria-label': error ? `${aria} ${error}` : aria,
        'aria-pressed': isPlan,
        title: error ? `${title}\n${error}` : title,
        disabled,
        style: {
          '--ms-bg': tone.background,
          '--ms-fg': tone.color,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          height: '28px',
          padding: '0 8px',
          border: 'none',
          borderRadius: 'var(--dsw-radius-sm, 6px)',
          font: 'inherit',
          fontSize: '13px',
          fontWeight: 600,
          lineHeight: '20px',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.6 : 1,
          transition: 'background-color 120ms ease',
        },
        onClick,
      }, [
        h('span', { key: 'icon', 'aria-hidden': true, style: { fontSize: '13px', lineHeight: '1' } }, isPlan ? '📋' : '🛠️'),
        h('span', { key: 'label' }, label),
        h('span', {
          key: 'hint',
          'aria-hidden': true,
          style: {
            fontSize: '10px',
            lineHeight: '1',
            padding: '2px 4px',
            borderRadius: '3px',
            background: `color-mix(in srgb, ${tone.color} 14%, transparent)`,
          },
        }, 'Tab'),
        error ? h('span', { key: 'error', 'aria-hidden': true, style: { fontWeight: 700 } }, '⚠') : null,
      ]);
    }

    return {
      inject: ['slots', 'remote', 'remote.commands', 'remote.session', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: I18N.en, pl: I18N.pl, zh: I18N.zh }), 'mode-switcher: dictionaries');

        ctx.effect(() => {
          const style = document.createElement('style');
          style.textContent = CHIP_CSS;
          document.head.appendChild(style);
          return () => style.remove();
        }, 'mode-switcher: chip styles');

        ctx.effect(() => {
          let tabLatch = false;
          const onKeyDown = (event) => {
            if (event.defaultPrevented) return;
            if (!toggleTabAllowed(event, false)) return;
            const element = document.activeElement;
            if (!element || !isComposerElement(element)) return;
            if (composerMenuOpen()) return;
            const chip = chipFor(element);
            if (chip === null || chip.disabled === true) return;
            if (tabLatch) return;
            tabLatch = true;
            event.preventDefault();
            event.stopPropagation();
            chip.click();
          };
          const onKeyUp = (event) => {
            if (event.key === 'Tab') tabLatch = false;
          };
          const onBlur = () => {
            tabLatch = false;
          };
          window.addEventListener('keydown', onKeyDown, true);
          window.addEventListener('keyup', onKeyUp, true);
          window.addEventListener('blur', onBlur);
          return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('keyup', onKeyUp, true);
            window.removeEventListener('blur', onBlur);
          };
        }, 'mode-switcher: tab listener');

        ctx.slots.inject('conversation.input.plan', () => ctx.slots.register({
          name: 'conversation.input.plan',
          priority: -10,
          locale: NS,
          inject: (sessionId) => ({
            sessionId,
            toggleMode: (currentPlan, currentSelection) => toggleMode(ctx, sessionId, currentPlan, currentSelection),
            applyModel: (model) => selectSessionModel(ctx, sessionId, model),
          }),
        }, ModeChip));

        // The chip already shows the mode; echoing every toggle as a /plan command row floods the chat.
        ctx.slots.inject('conversation.chat.commandview', () => ctx.slots.register({
          name: 'conversation.chat.commandview',
          key: 'plan',
          priority: -10,
        }, () => null));
      },
      __test: {
        NS,
        PRESET_COOKIE_PREFIX,
        PRESET_LOCAL_PREFIX,
        cookieName,
        localKey,
        normalizeModel,
        sameModel,
        storedFrom,
        parsePresets,
        serializePresets,
        cookieString,
        readCookie,
        getPresets,
        readPresetState,
        savePresets,
        clearPresetIfSame,
        storageStatus,
        toggleTabAllowed,
        isComposerElement,
        chipFor,
        toggleMode,
        decide,
      },
    };
  },
});
