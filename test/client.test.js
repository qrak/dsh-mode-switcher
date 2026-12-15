import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadClient() {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  let definition;
  const jar = new Map();
  const document = {};
  Object.defineProperty(document, 'cookie', {
    get: () => Array.from(jar, ([name, value]) => `${name}=${value}`).join('; '),
    set: (raw) => {
      const pair = String(raw).split(';')[0];
      const at = pair.indexOf('=');
      if (at > 0) jar.set(pair.slice(0, at), pair.slice(at + 1));
    },
  });
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value; } } },
    document,
  };
  const localStore = new Map();
  sandbox.localStorage = {
    getItem: (key) => (localStore.has(key) ? localStore.get(key) : null),
    setItem: (key, value) => localStore.set(key, String(value)),
    removeItem: (key) => localStore.delete(key),
  };
  vm.runInNewContext(source, sandbox, { filename: 'client.js' });
  assert.ok(definition, 'client module registers itself');
  const react = {
    createElement: () => null,
    useState: () => [undefined, () => {}],
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
  };
  const exported = definition.factory((id) => {
    assert.equal(id, 'react', 'client requires only React');
    return react;
  });
  return { definition, exported, sandbox, localStore };
}

const { definition, exported, localStore: sharedLocalStore } = loadClient();
const core = exported.__test;
const plain = (value) => JSON.parse(JSON.stringify(value));

test('module identity and injects', () => {
  assert.equal(definition.id, '@qrak/dsh-mode-switcher');
  assert.deepEqual(plain(exported.inject), ['slots', 'remote', 'remote.commands', 'remote.session', 'locale']);
});

test('normalizeModel validates and trims', () => {
  assert.equal(core.normalizeModel(null), null);
  assert.equal(core.normalizeModel('x'), null);
  assert.equal(core.normalizeModel({ provider: 'p' }), null);
  assert.equal(core.normalizeModel({ provider: ' ', model: 'm' }), null);
  assert.deepEqual(
    plain(core.normalizeModel({ provider: ' p ', model: ' m ', reasoningEffort: ' max ', extra: true })),
    { provider: 'p', model: 'm', reasoningEffort: 'max' },
  );
  assert.deepEqual(plain(core.normalizeModel({ provider: 'p', model: 'm', reasoningEffort: '' })), { provider: 'p', model: 'm' });
  assert.deepEqual(plain(core.normalizeModel({ provider: 'p', model: 'm', reasoningEffort: 5 })), { provider: 'p', model: 'm' });
});

test('sameModel compares provider, model and default effort', () => {
  assert.equal(core.sameModel({ provider: 'p', model: 'm' }, { provider: 'p', model: 'm', reasoningEffort: '' }), true);
  assert.equal(core.sameModel({ provider: 'p', model: 'm' }, { provider: 'p', model: 'm', reasoningEffort: 'high' }), false);
  assert.equal(core.sameModel({ provider: 'p', model: 'm' }, { provider: 'q', model: 'm' }), false);
  assert.equal(core.sameModel(null, { provider: 'p', model: 'm' }), false);
});

test('parsePresets tolerates missing, corrupt and old-format data', () => {
  const empty = { plan: null, build: null };
  assert.deepEqual(plain(core.parsePresets('')), empty);
  assert.deepEqual(plain(core.parsePresets('not json')), empty);
  assert.deepEqual(plain(core.parsePresets('[]')), empty);
  assert.deepEqual(plain(core.parsePresets(JSON.stringify({ v: 1, plan: { provider: 'p', model: 'm' } }))), empty);
  assert.deepEqual(plain(core.parsePresets(JSON.stringify({ v: 3, plan: { provider: 'p', model: 'm' } }))), empty);
  assert.deepEqual(
    plain(core.parsePresets(JSON.stringify({ v: 2, plan: { provider: 'p', model: 'plan', reasoningEffort: 'max' } }))),
    { plan: { provider: 'p', model: 'plan', reasoningEffort: 'max' }, build: null },
  );
});

test('serializePresets round-trips through parsePresets', () => {
  const presets = {
    plan: { provider: 'p', model: 'plan', reasoningEffort: 'max' },
    build: { provider: 'p', model: 'build' },
  };
  const raw = core.serializePresets(presets);
  assert.deepEqual(plain(core.parsePresets(raw)), presets);
  assert.deepEqual(plain(core.parsePresets(core.serializePresets({ plan: null, build: null }))), { plan: null, build: null });
});

test('cookieString sets host-wide persistence attributes', () => {
  const raw = core.cookieString('k', '{"v":1}');
  assert.match(raw, /^k=/);
  assert.match(raw, /%7B%22v%22%3A1%7D/);
  assert.match(raw, /path=\//);
  assert.match(raw, /max-age=34560000/);
  assert.match(raw, /SameSite=Lax/);
});

test('readCookie decodes the matching name and rejects malformed values', () => {
  assert.equal(core.readCookie('k', 'a=1; k=%7B%22v%22%3A1%7D; b=2'), '{"v":1}');
  assert.equal(core.readCookie('k', 'a=1'), null);
  assert.equal(core.readCookie('k', 'k=%'), null);
  assert.equal(core.readCookie('k', 'k=first; k=second'), 'first');
});

test('toggleTabAllowed only accepts plain, non-composing Tab', () => {
  const base = { key: 'Tab' };
  assert.equal(core.toggleTabAllowed(base, false), true);
  assert.equal(core.toggleTabAllowed({ ...base, shiftKey: true }, false), false);
  assert.equal(core.toggleTabAllowed({ ...base, ctrlKey: true }, false), false);
  assert.equal(core.toggleTabAllowed({ ...base, altKey: true }, false), false);
  assert.equal(core.toggleTabAllowed({ ...base, metaKey: true }, false), false);
  assert.equal(core.toggleTabAllowed({ ...base, repeat: true }, false), false);
  assert.equal(core.toggleTabAllowed({ ...base, isComposing: true }, false), false);
  assert.equal(core.toggleTabAllowed(base, true), false);
  assert.equal(core.toggleTabAllowed({ key: 'Enter' }, false), false);
  assert.equal(core.toggleTabAllowed(null, false), false);
});

const model = (name, effort) => ({ provider: 'p', model: name, ...(effort ? { reasoningEffort: effort } : {}) });

test('decide adopts the session model, restores on a mode change and saves manual picks', () => {
  const build = model('build', 'high');
  const plan = model('plan', 'max');

  // A session's first render adopts its model: a saved preset must not override what the user picked.
  const first = core.decide({ mode: null, model: null }, { mode: false, model: build, switching: false });
  assert.equal(first.action, 'save');
  assert.deepEqual(plain(first.state), { mode: false, model: build });

  const stable = core.decide(first.state, { mode: false, model: build, switching: false });
  assert.equal(stable.action, 'none');

  const manual = core.decide(stable.state, { mode: false, model: model('build', 'max'), switching: false });
  assert.equal(manual.action, 'save');

  const external = core.decide(manual.state, { mode: true, model: plan, switching: false });
  assert.equal(external.action, 'restore');
  assert.deepEqual(plain(external.state), { mode: true, model: plan });

  const inFlight = core.decide(external.state, { mode: false, model: plan, switching: true });
  assert.equal(inFlight.action, 'none');
  assert.deepEqual(plain(inFlight.state), { mode: false, model: plan });

  const missingModel = core.decide({ mode: true, model: null }, { mode: true, model: null, switching: false });
  assert.equal(missingModel.action, 'none');

  const lateModel = core.decide({ mode: true, model: null }, { mode: true, model: plan, switching: false });
  assert.equal(lateModel.action, 'save');

  // A projection without a model keeps the last known one instead of forgetting it.
  const dropped = core.decide(external.state, { mode: true, model: null, switching: false });
  assert.deepEqual(plain(dropped.state), { mode: true, model: plan });
});

test('presets persist per conversation through the cookie and localStorage', () => {
  const presets = {
    plan: model('plan', 'max'),
    build: model('build', 'high'),
  };
  core.savePresets('session-save', presets);
  assert.deepEqual(plain(core.getPresets('session-save')), presets);
  assert.deepEqual(plain(core.readPresetState('session-save')), { presets, storage: 'cookie' });
  assert.equal(core.storageStatus('session-save'), 'cookie');
  assert.ok(sharedLocalStore.has(core.localKey('session-save')));
  assert.match(core.cookieName('session-save'), /^dsh_mode_switcher_presets_v2_/);
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  assert.ok(source.includes('document.cookie'));
  assert.ok(source.includes('localStorage.setItem'));
});

test('one conversation preset never leaks into another', () => {
  const a = { plan: model('plan-a', 'max'), build: model('build-a', 'high') };
  const b = { plan: model('plan-b', 'low'), build: model('build-b', 'high') };
  core.savePresets('conversation-a', a);
  core.savePresets('conversation-b', b);
  assert.deepEqual(plain(core.getPresets('conversation-a')), a);
  assert.deepEqual(plain(core.getPresets('conversation-b')), b);
  assert.deepEqual(plain(core.getPresets('conversation-new')), { plan: null, build: null });
});

// Mirrors the DOM the plugin lives in: one composer card per session, with the
// contenteditable host marked by data-composer-input and controls beside it.
function fakeComposer(label) {
  const chip = { tag: `chip-${label}`, disabled: false, clicks: 0, click() { chip.clicks += 1; } };
  const card = {
    tag: `card-${label}`,
    parentElement: null,
    closest: (selector) => (selector === '[data-composer-card]' ? card : null),
    querySelector: (selector) => (selector === 'button[data-mode-switcher]' ? chip : null),
  };
  const input = {
    tag: `input-${label}`,
    parentElement: card,
    closest: (selector) => {
      if (selector === '[data-composer-input]') return input;
      if (selector === '[data-composer-card]') return card;
      return null;
    },
  };
  const button = {
    tag: `button-${label}`,
    parentElement: card,
    closest: (selector) => (selector === '[data-composer-card]' ? card : null),
  };
  return { card, chip, input, button };
}

test('chipFor returns the chip of the composer holding the caret', () => {
  const a = fakeComposer('a');
  const b = fakeComposer('b');
  assert.equal(core.chipFor(a.input), a.chip);
  assert.equal(core.chipFor(b.input), b.chip);
  assert.equal(core.chipFor(a.card), a.chip);
});

test('chipFor returns null outside a composer card', () => {
  const orphan = { closest: () => null };
  assert.equal(core.chipFor(orphan), null);
  assert.equal(core.chipFor(null), null);
  assert.equal(core.chipFor(undefined), null);
});

test('only the contenteditable composer input claims Tab, not controls in the card', () => {
  const composer = fakeComposer('a');
  assert.equal(core.isComposerElement(composer.input), true);
  assert.equal(core.isComposerElement(composer.button), false);
  assert.equal(core.isComposerElement(composer.card), false);
  assert.equal(core.isComposerElement({ closest: () => null }), false);
});

test('the Tab listener ignores controls and injects and removes its CSS', () => {
  const { exported, sandbox } = loadClient();
  const listeners = new Map();
  sandbox.window.addEventListener = (type, fn) => { listeners.set(type, fn); };
  sandbox.window.removeEventListener = (type) => { listeners.delete(type); };
  const styles = [];
  sandbox.document.head = { appendChild: (style) => { styles.push(style); style.removed = false; } };
  sandbox.document.createElement = () => ({ textContent: '', remove() { this.removed = true; } });
  let queries = 0;
  sandbox.document.querySelector = () => { queries += 1; return null; };
  const cleanups = [];
  const ctx = {
    effect: (fn) => { cleanups.push(fn()); },
    locale: { register: () => () => {} },
    slots: { inject: (_name, fn) => fn(), register: () => () => {} },
    remote: {
      commands: { execute: async () => ({ ok: true, value: {} }) },
      session: { selectModel: async () => ({ ok: true, value: { selected: null } }) },
    },
  };
  exported.apply(ctx);
  assert.equal(styles.length, 1);
  assert.match(styles[0].textContent, /--ms-bg/);

  const keydown = listeners.get('keydown');
  const keyup = listeners.get('keyup');
  const press = () => {
    const event = {
      key: 'Tab',
      defaultPrevented: false,
      repeat: false,
      isComposing: false,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() {},
    };
    keydown(event);
    return event;
  };

  const composer = fakeComposer('a');
  sandbox.document.activeElement = composer.input;
  assert.equal(press().defaultPrevented, true);
  assert.equal(composer.chip.clicks, 1);
  assert.equal(queries, 2, 'the editable composer checks for an open listbox');

  keyup({ key: 'Tab' });
  sandbox.document.activeElement = composer.button;
  assert.equal(press().defaultPrevented, false);
  assert.equal(composer.chip.clicks, 1);
  assert.equal(queries, 2, 'controls in the card do not touch the DOM for Tab');

  sandbox.document.activeElement = { closest: () => null };
  assert.equal(press().defaultPrevented, false);
  assert.equal(composer.chip.clicks, 1);
  assert.equal(queries, 2, 'editable elements outside the composer do not touch the DOM for Tab');

  for (const cleanup of cleanups) {
    if (typeof cleanup === 'function') cleanup();
  }
  assert.equal(styles[0].removed, true);
  assert.equal(listeners.size, 0);
});

const okCommands = (calls) => ({
  execute: async (sessionId, command) => {
    calls.push(`${sessionId}:${command}`);
    return { ok: true, value: {} };
  },
});
const okModel = { selectModel: async () => ({ ok: true, value: { selected: null } }) };

test('toggleMode restores the target conversation preset, never another conversation preset', async () => {
  const buildA = model('build-a', 'high');
  const planA = model('plan-a', 'max');
  const buildB = model('build-b', 'low');
  const planB = model('plan-b', 'max');
  const buildC = model('build-c', 'high');
  core.savePresets('conversation-a', { plan: planA, build: buildA });
  core.savePresets('conversation-b', { plan: planB, build: buildB });
  const selected = [];
  const ctx = {
    remote: {
      commands: okCommands([]),
      session: {
        selectModel: async (request) => {
          selected.push(request);
          return { ok: true, value: { selected: request } };
        },
      },
    },
  };

  assert.equal((await core.toggleMode(ctx, 'conversation-a', false, buildA)).ok, true);
  assert.equal((await core.toggleMode(ctx, 'conversation-b', false, buildB)).ok, true);
  assert.deepEqual(plain(selected), [
    { sessionId: 'conversation-a', ...planA },
    { sessionId: 'conversation-b', ...planB },
  ]);
  assert.deepEqual(plain(core.getPresets('conversation-a')), { plan: planA, build: buildA });
  assert.deepEqual(plain(core.getPresets('conversation-b')), { plan: planB, build: buildB });

  assert.equal((await core.toggleMode(ctx, 'conversation-new', false, buildC)).ok, true);
  assert.equal(selected.length, 2, 'an empty conversation inherits its own current model');
  assert.deepEqual(plain(core.getPresets('conversation-new')), { plan: buildC, build: buildC });
  assert.deepEqual(plain(core.getPresets('conversation-a')), { plan: planA, build: buildA });
});

test('toggleMode blocks only an in-flight switch and accepts the next one immediately after it settles', async () => {
  core.savePresets('session-a', { plan: null, build: null });
  const calls = [];
  let release;
  const ctx = {
    remote: {
      commands: {
        execute: (sessionId, command) => {
          calls.push(`${sessionId}:${command}`);
          return sessionId === 'session-a' && command === '/plan'
            ? new Promise((resolve) => { release = resolve; })
            : Promise.resolve({ ok: true, value: {} });
        },
      },
      session: okModel,
    },
  };
  const build = model('build', 'high');

  const first = core.toggleMode(ctx, 'session-a', false, build);
  const repeat = await core.toggleMode(ctx, 'session-a', false, build);
  assert.equal(repeat.ok, false);
  assert.equal(repeat.silent, true);
  assert.deepEqual(calls, ['session-a:/plan'], 'the in-flight press must not reach the host twice');

  release({ ok: true, value: {} });
  assert.equal((await first).ok, true);

  const next = await core.toggleMode(ctx, 'session-a', true, build);
  assert.equal(next.ok, true);
  assert.deepEqual(calls, ['session-a:/plan', 'session-a:/plan off'], 'no time-based cooldown remains');

  const other = await core.toggleMode(ctx, 'session-b', false, build);
  assert.equal(other.ok, true);
  assert.deepEqual(calls.at(-1), 'session-b:/plan', 'another session is independent');
});

test('a failed selectModel result is visible and clears the invalid preset', async () => {
  const build = model('build', 'high');
  const invalid = model('missing', 'max');
  core.savePresets('session-fail', { plan: invalid, build });
  const calls = [];
  const ctx = {
    remote: {
      commands: okCommands(calls),
      session: {
        selectModel: async () => ({
          ok: false,
          error: { code: 'session/model-unavailable', message: 'model is gone' },
        }),
      },
    },
  };

  const result = await core.toggleMode(ctx, 'session-fail', false, build);
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'model');
  assert.equal(result.error, 'session/model-unavailable: model is gone');
  assert.deepEqual(plain(core.getPresets('session-fail')), { plan: null, build });
  assert.deepEqual(calls, ['session-fail:/plan']);
});

test('a late model failure does not clear a preset saved in the meantime', async () => {
  const build = model('build', 'high');
  const invalid = model('missing', 'max');
  const newer = model('newer', 'max');
  core.savePresets('session-race', { plan: invalid, build });
  let settleModel;
  const ctx = {
    remote: {
      commands: okCommands([]),
      session: {
        selectModel: () => new Promise((resolve) => { settleModel = resolve; }),
      },
    },
  };

  const pending = core.toggleMode(ctx, 'session-race', false, build);
  await new Promise((resolve) => setTimeout(resolve, 0));
  core.savePresets('session-race', { plan: newer, build });
  settleModel({ ok: false, error: { code: 'session/model-unavailable', message: 'model is gone' } });
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'model');
  assert.deepEqual(plain(core.getPresets('session-race')), { plan: newer, build });
});
