/**
 * Plan-mode helpers shared by the host entry: the stale-notice filter and the
 * logged plan state both read.
 *
 * DSH's plan-mode plugin narrates a mode change twice: `agent.inject` while the
 * turn is closed (the notice waits in the agent inbox) and a message appended in
 * `agent/pre-step` while a turn is open. Inbox entries are claimed at the next
 * pre-step, so several toggles can deliver a pile of notices in one step, each
 * describing a past state. The plan policy already carries the live state, so
 * only a notice that matches it is worth keeping.
 * @module @qrak/dsh-mode-switcher/filter
 */

/** Text the host puts in the notice while entering plan mode. */
export const PLAN_ON = 'The user switched this session to plan mode.';

/** Text the host puts in the notice while leaving plan mode. */
export const PLAN_OFF = 'The user switched this session back to the default mode.';

/**
 * @param {unknown} message - one entry of a prepared step's messages.
 * @returns {boolean} whether the entry is a host narration of a mode change.
 */
export function isPlanNotice(message) {
  if (message === null || typeof message !== 'object') return false;
  const source = message.source;
  return source !== null && typeof source === 'object' &&
    source.kind === 'plan-mode' && source.form === 'notice';
}

/**
 * @param {Array} messages - the prepared step's messages.
 * @param {boolean} isPlan - the logged plan-mode state of the session.
 * @returns {Array} the same array when nothing changed, else a filtered copy.
 */
export function keepPlanNotices(messages, isPlan) {
  if (!Array.isArray(messages)) return messages;
  const wanted = isPlan === true ? PLAN_ON : PLAN_OFF;
  let kept = false;
  let removed = 0;
  const keptMessages = [];
  for (const message of messages) {
    if (!isPlanNotice(message)) {
      keptMessages.push(message);
      continue;
    }
    const summary = message.source.summary;
    if (!kept && summary === wanted) {
      kept = true;
      keptMessages.push(message);
      continue;
    }
    removed += 1;
  }
  return removed === 0 ? messages : keptMessages;
}

/**
 * Read the session's plan state from its own event log, newest first. This is
 * the same source the host projection folds, so it needs no service: a plugin in
 * the profile cannot count on `ctx.get('planMode')` being mounted, and a stale
 * cache would be worse than the notices it filters.
 * @param {unknown} session - the agent's session.
 * @returns {boolean|undefined} the logged state, or undefined when unknown.
 */
export function latestPlanMode(session) {
  if (session === null || typeof session !== 'object' || typeof session.snapshotEvents !== 'function') {
    return undefined;
  }
  let events;
  try {
    events = session.snapshotEvents();
  } catch (_error) {
    return undefined;
  }
  if (!Array.isArray(events)) return undefined;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === null || typeof event !== 'object' || event.type !== 'plan/mode') continue;
    return event.data?.active === true;
  }
  return undefined;
}
