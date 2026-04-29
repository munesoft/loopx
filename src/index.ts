/**
 * @munesoft/loopx — Universal loop controller for AI agents and async workflows.
 *
 * Primary API:
 *   await loopx(async (step) => { ... });
 *   await loopx(async (step) => { ... }, { maxIterations: 10 });
 *   const c = loopx.controller(); await c.run(async (step) => { ... });
 */
import type {
  LoopFn,
  LoopOptions,
  LoopResult,
  LoopController,
} from "./core/types.js";
import { runLoop } from "./core/runner.js";
import { createController } from "./control/index.js";

/**
 * Run a loop. Each iteration calls `fn` with a fresh `step` object.
 *
 * The loop stops when any of these happen:
 *   - the body calls step.stop()
 *   - maxIterations is reached (defaults to 1000 as a safety net)
 *   - timeout elapses
 *   - the stop predicate returns true
 *   - an external AbortSignal aborts
 *   - the body throws and isn't suppressed by onError
 *   - ai mode detects stagnation in step.next() data
 *
 * @example
 * ```ts
 * await loopx(async (step) => {
 *   if (step.iteration >= 5) step.stop();
 * });
 * ```
 */
function loopx<
  TState extends Record<string, unknown> = Record<string, unknown>,
  TData = unknown,
>(fn: LoopFn<TState, TData>, options?: LoopOptions<TState, TData>): Promise<LoopResult<TState>> {
  return runLoop<TState, TData>(fn, options);
}

/**
 * Create a controller for pause / resume / stop control over a loop.
 *
 * @example
 * ```ts
 * const c = loopx.controller();
 * const done = c.run(async (step) => { ... });
 * c.pause();
 * c.resume();
 * await done;
 * ```
 */
function controller<
  TState extends Record<string, unknown> = Record<string, unknown>,
  TData = unknown,
>(): LoopController<TState, TData> {
  return createController<TState, TData>();
}

// Attach controller as a static for the documented `loopx.controller()` form,
// while keeping the named export available for users who prefer it.
type LoopxFn = typeof loopx & {
  controller: typeof controller;
};

(loopx as LoopxFn).controller = controller;

export default loopx as LoopxFn;
export { loopx, controller };

// Public type re-exports for TypeScript consumers.
export type {
  Step,
  LoopFn,
  LoopOptions,
  LoopResult,
  LoopController,
  LoopHooks,
  StopReason,
} from "./core/types.js";
