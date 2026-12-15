import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../index.js';
import { PLAN_ON } from '../filter.js';

function fakeCtx() {
  const listeners = [];
  return {
    listeners,
    on: (event, listener) => { listeners.push({ event, listener }); return () => {}; },
  };
}

const session = (events) => ({ snapshotEvents: () => events });
const planEvent = (active) => ({ type: 'plan/mode', data: { active } });
const notice = (summary) => ({ type: 'user', content: [], source: { kind: 'plan-mode', form: 'notice', summary } });

test('the host entry only registers the pre-step notice filter', () => {
  const ctx = fakeCtx();
  apply(ctx, { policy: 'ignored legacy policy' });
  assert.equal(ctx.listeners.length, 1);
  assert.equal(ctx.listeners[0].event, 'agent/pre-step');
});

test('the pre-step filter keeps only the notice that matches the logged mode', async () => {
  const ctx = fakeCtx();
  apply(ctx);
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
  apply(ctx);
  const filter = ctx.listeners[0].listener;
  const decision = { kind: 'enter', messages: [] };
  assert.equal(await filter({ agent: { session: {} }, signal: { aborted: false } }, async () => decision), decision);
  const rejected = { kind: 'reject', messages: [] };
  assert.equal(await filter({ agent: { session: session([planEvent(true)]) }, signal: { aborted: false } }, async () => rejected), rejected);
});
