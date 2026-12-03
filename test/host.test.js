import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, POLICY_CONTEXT, POLICY_ORDER, POLICY_VARIABLE } from '../index.js';
import { PLAN_ON } from '../filter.js';

function fakeCtx() {
  const contexts = [];
  const variables = [];
  const listeners = [];
  return {
    contexts,
    variables,
    listeners,
    systemPrompt: {
      context: (context) => { contexts.push(context); return () => {}; },
      variable: (name, provider) => { variables.push({ name, provider }); return () => {}; },
    },
    on: (event, listener) => { listeners.push({ event, listener }); return () => {}; },
  };
}

const session = (events) => ({ snapshotEvents: () => events });
const planEvent = (active) => ({ type: 'plan/mode', data: { active } });
const notice = (summary) => ({ type: 'user', content: [], source: { kind: 'plan-mode', form: 'notice', summary } });

test('the policy becomes runtime context that follows the logged plan state', () => {
  const ctx = fakeCtx();
  apply(ctx, { policy: 'POLICY\n' });
  assert.equal(ctx.contexts.length, 1);
  const [context] = ctx.contexts;
  assert.equal(context.name, POLICY_CONTEXT);
  assert.equal(context.order, POLICY_ORDER);
  assert.equal(context.required, true, 'survives a disabled optional runtime context');
  assert.equal(context.text({ agent: { session: session([planEvent(true)]) } }), 'POLICY');
  assert.equal(context.text({ agent: { session: session([planEvent(false)]) } }), '');
  assert.equal(context.text({ agent: { session: session([]) } }), '');
  assert.equal(context.text({}), '');
});

test('an empty policy registers no context but keeps the notice filter', () => {
  const ctx = fakeCtx();
  apply(ctx, { policy: '   ' });
  assert.equal(ctx.contexts.length, 0);
  assert.equal(ctx.listeners.length, 1);
  assert.equal(ctx.listeners[0].event, 'agent/pre-step');
});

test('the policy variable renders empty so the section disappears from the prompt', () => {
  const ctx = fakeCtx();
  apply(ctx, { policy: 'POLICY' });
  assert.deepEqual(ctx.variables.map((entry) => entry.name), [POLICY_VARIABLE]);
  assert.equal(ctx.variables[0].provider(), '', 'an empty section is dropped by renderPrompt');

  const bare = fakeCtx();
  apply(bare, {});
  assert.equal(bare.variables.length, 1, 'served even without a policy, so the section never throws');
});

test('the pre-step filter keeps only the notice that matches the logged mode', async () => {
  const ctx = fakeCtx();
  apply(ctx, {});
  const filter = ctx.listeners[0].listener;
  const kept = { type: 'user', content: [] };
  const messages = [notice(PLAN_ON), notice(PLAN_ON), kept];
  const out = await filter(
    { agent: { session: session([planEvent(false)]) }, signal: { aborted: false } },
    async () => ({ kind: 'enter', messages }),
  );
  assert.deepEqual(out.messages, [kept], 'plan off drops both "to plan mode" notices');
  assert.notEqual(out.messages, messages);
});

test('the filter fails open on an unreadable session and on a rejected step', async () => {
  const ctx = fakeCtx();
  apply(ctx, {});
  const filter = ctx.listeners[0].listener;
  const decision = { kind: 'enter', messages: [] };
  assert.equal(await filter({ agent: { session: {} }, signal: { aborted: false } }, async () => decision), decision);
  const rejected = { kind: 'reject', messages: [] };
  assert.equal(await filter({ agent: { session: session([planEvent(true)]) }, signal: { aborted: false } }, async () => rejected), rejected);
});
