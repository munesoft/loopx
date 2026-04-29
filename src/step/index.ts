/**
 * Step factory — produces the per-iteration `step` object passed to user fns.
 *
 * The Step is a thin facade over the loop's internal control state. It exposes
 * iteration count, shared state, and the two control verbs the user calls:
 * stop() and next(data).
 */
import type { Step } from "../core/types.js";

/**
 * Internal control surface used by the runner to coordinate with a Step.
 * Not exported — Steps are constructed by the runner only.
 */
export interface StepInternals<TData> {
  /** Called by step.stop(); records reason and triggers abort. */
  requestStop: (reason?: string) => void;
  /** Called by step.next(); buffers data for the next iteration. */
  setNextData: (data: TData) => void;
  /** Returns true once the loop has been told to stop. */
  isStopped: () => boolean;
}

export function createStep<TState, TData>(
  iteration: number,
  state: TState,
  signal: AbortSignal,
  data: TData | undefined,
  internals: StepInternals<TData>,
): Step<TState, TData> {
  // Use a plain object with property accessors so users can read `step.state`
  // and mutate it directly (e.g. `step.state.count = 1`).
  const step: Step<TState, TData> = {
    iteration,
    state,
    signal,
    data,
    get stopped() {
      return internals.isStopped();
    },
    stop(reason?: string) {
      internals.requestStop(reason);
    },
    next(d: TData) {
      internals.setNextData(d);
    },
  };
  return step;
}
