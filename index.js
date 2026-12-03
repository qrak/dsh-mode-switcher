/**
 * Bundle host entry: plan mode's policy travels as runtime context instead of a
 * system-prompt section, and stale plan notices never reach the model.
 *
 * The plan:policy section lives at surface node 0, so entering or leaving plan
 * mode rewrote the start of every request and made the provider re-read the
 * whole prompt. A runtime-context contribution is appended after the cached
 * history instead, so a mode toggle costs a few hundred tokens, not a full
 * prompt read. The policy text is the deployment's, so it arrives as the row
 * config; with an empty `policy` this entry registers no context at all.
 * @module @qrak/dsh-mode-switcher
 */
import { keepPlanNotices, latestPlanMode } from './filter.js';

/** Cordis plugin name used by loader diagnostics. */
export const name = 'mode-switcher';

/** The host seam this entry contributes to. */
export const inject = ['systemPrompt'];

/** Context name, distinct from the `plan:policy` section it replaces. */
export const POLICY_CONTEXT = 'mode-switcher:plan-policy';

/** Sort position inside the runtime-context snapshot; any finite number works. */
export const POLICY_ORDER = 900;

/**
 * Placeholder the profile's `plan-mode` section renders instead of the guidance.
 *
 * `PlanModeConfig` refuses an empty `section`, so the section cannot simply be
 * cleared. Pointed at this variable it interpolates to an empty string, and
 * `renderPrompt` drops an empty section, so entering or leaving plan mode leaves
 * the system prompt byte-identical — which is the whole point: the prompt lives
 * at surface node 0, and any change there invalidates the provider's prefix.
 */
export const POLICY_VARIABLE = 'plan_policy';

/**
 * Register the policy context and the stale-notice filter.
 * @param ctx - plugin context carrying the `systemPrompt` seam.
 * @param config - the row config; `policy` is the plan-mode guidance text.
 */
export function apply(ctx, config = {}) {
  const policy = typeof config?.policy === 'string' ? config.policy.trim() : '';

  // Registered even without a policy: a section pointing here throws on an
  // unknown variable, so the profile must never describe a name nobody serves.
  ctx.systemPrompt.variable(POLICY_VARIABLE, () => '');

  if (policy.length > 0) {
    // shortcut: one snapshotEvents() scan per assembly and per pre-step, cache it
    // if a session with tens of thousands of events shows latency.
    ctx.systemPrompt.context({
      name: POLICY_CONTEXT,
      order: POLICY_ORDER,
      required: true,
      text: (assembly) => (latestPlanMode(assembly?.agent?.session) === true ? policy : ''),
    });
  }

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
