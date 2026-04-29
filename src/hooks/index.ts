/**
 * Hook execution helpers.
 *
 * Hooks are user-supplied callbacks that may be sync or async. We always
 * await them so the loop respects ordering, but we isolate hook errors so
 * that a buggy onStep handler can't take down the loop unexpectedly —
 * instead, hook errors propagate to onError if defined, otherwise they bubble.
 */
import type { LoopHooks, Step, StopReason, LoopResult } from "../core/types.js";

export async function fireOnStart<TState, TData>(
  hooks: LoopHooks<TState, TData>,
): Promise<void> {
  if (hooks.onStart) await hooks.onStart();
}

export async function fireOnStep<TState, TData>(
  hooks: LoopHooks<TState, TData>,
  step: Step<TState, TData>,
): Promise<void> {
  if (hooks.onStep) await hooks.onStep(step);
}

export async function fireOnStop<TState, TData>(
  hooks: LoopHooks<TState, TData>,
  reason: StopReason,
  detail?: string,
): Promise<void> {
  if (hooks.onStop) await hooks.onStop(reason, detail);
}

export async function fireOnError<TState, TData>(
  hooks: LoopHooks<TState, TData>,
  error: unknown,
  step: Step<TState, TData>,
): Promise<boolean> {
  if (!hooks.onError) return false;
  // Returning truthy from onError suppresses the error and continues the loop.
  const result = await hooks.onError(error, step);
  return Boolean(result);
}

export async function fireOnComplete<TState, TData>(
  hooks: LoopHooks<TState, TData>,
  result: LoopResult<TState>,
): Promise<void> {
  if (hooks.onComplete) await hooks.onComplete(result);
}
