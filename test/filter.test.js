import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_OFF, PLAN_ON, keepPlanNotices, isPlanNotice, latestPlanMode } from '../filter.js';

const notice = (text) => ({
  type: 'user',
  content: [{ type: 'text', text }],
  source: { kind: 'plan-mode', form: 'notice', summary: text },
});
const userText = (text) => ({ type: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } });

test('isPlanNotice accepts host narrations only', () => {
  assert.equal(isPlanNotice(notice(PLAN_ON)), true);
  assert.equal(isPlanNotice(userText(PLAN_ON)), false);
  assert.equal(isPlanNotice({ source: { kind: 'plan-mode', form: 'other' } }), false);
  assert.equal(isPlanNotice(null), false);
  assert.equal(isPlanNotice('text'), false);
});

test('a stale notice is dropped and the matching one survives', () => {
  const messages = [userText('go'), notice(PLAN_ON), notice(PLAN_ON)];
  const kept = keepPlanNotices(messages, false);
  assert.deepEqual(kept, [messages[0]], 'plan off: both "to plan mode" notices are wrong');
  assert.notEqual(kept, messages);
});

test('duplicates collapse to one notice', () => {
  const messages = [notice(PLAN_ON), notice(PLAN_ON), notice(PLAN_ON)];
  const kept = keepPlanNotices(messages, true);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].source.summary, PLAN_ON);
});

test('messages that are not notices are never touched, and the array is reused when nothing changes', () => {
  const messages = [userText('a'), { type: 'tool/result' }, notice(PLAN_OFF)];
  assert.equal(keepPlanNotices(messages, false), messages);
  assert.equal(keepPlanNotices(messages, false)[0], messages[0]);
  assert.equal(keepPlanNotices('nope', true), 'nope');
  assert.deepEqual(keepPlanNotices([userText('x')], true).length, 1);
});

const event = (type, active) => ({ type, data: { active } });

test('latestPlanMode reads the newest plan/mode event from the session log', () => {
  const session = (events) => ({ snapshotEvents: () => events });
  assert.equal(latestPlanMode(session([event('plan/mode', true)])), true);
  assert.equal(latestPlanMode(session([event('plan/mode', true), event('step/start'), event('plan/mode', false)])), false);
  assert.equal(latestPlanMode(session([event('plan/mode', false), event('plan/mode', true)])), true);
  assert.equal(latestPlanMode(session([])), undefined);
  assert.equal(latestPlanMode(session([event('turn/start')])), undefined);
});

test('latestPlanMode fails open on anything it cannot read', () => {
  assert.equal(latestPlanMode(undefined), undefined);
  assert.equal(latestPlanMode({}), undefined);
  assert.equal(latestPlanMode({ snapshotEvents: () => 'nope' }), undefined);
  assert.equal(latestPlanMode({ snapshotEvents: () => { throw new Error('gone'); } }), undefined);
  assert.equal(latestPlanMode({ snapshotEvents: () => [null, event('plan/mode', true)] }), true);
});
