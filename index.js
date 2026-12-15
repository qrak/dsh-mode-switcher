/**
 * Bundle host entry: stale plan-mode notices never reach the model.
 *
 * DSH narrates a mode change from both `agent.inject` and `agent/pre-step`;
 * several toggles before the next step can leave a pile of notices describing
 * past states. Plan guidance and the live state come from the stock plan-mode
 * plugin, so only the notice matching the logged state is worth keeping.
 * @module @qrak/dsh-mode-switcher
 */
import { keepPlanNotices, latestPlanMode } from './filter.js';

/** Cordis plugin name used by loader diagnostics. */
export const name = 'mode-switcher';

/**
 * Register the stale-notice filter.
 * @param ctx - plugin context carrying the `agent/pre-step` event.
 */
export function apply(ctx) {
  // Registered at profile scope, so it sits before the per-agent listeners and
  // still sees the narration plan-mode appends on its way back out.
  ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
    const decision = await next();
    if (decision.kind === 'reject' || signal.aborted) return decision;
    if (agent === undefined || !Array.isArray(decision.messages)) return decision;
    const isPlan = latestPlanMode(agent.session);
    if (isPlan === undefined) return decision;
    const messages = keepPlanNotices(decision.messages, isPlan);
    return messages === decision.messages ? decision : { ...decision, messages };
  });
}
