/**
 * Core loop runner.
 *
 * This is the engine behind `loopx()` and `loopx.controller()`. It implements
 * the full lifecycle: start hook, iteration loop with timeout / max-iterations
 * / stop-condition / signal checks, error handling with retry, stagnation
 * detection in ai mode, pause/resume coordination, and the final complete hook.
 *
 * Design notes:
 *  - We always create our own internal AbortController and link it to any
 *    user-supplied signal. step.signal returns this internal controller's
 *    signal, so user code that reads it sees a coherent stop event regardless
 *    of which mechanism actually triggered the stop.
 *  - max_iterations defaults to 1000 even when the user doesn't set it. This
 *    is a *safety net* against runaway agents, not a design constraint — users
 *    who genuinely want unlimited iterations can pass Infinity.
 *  - Stop reasons follow priority order: explicit step.stop() / controller
 *    actions win over passive conditions like timeout or max_iterations,
 *    because the user's intent should be reflected in what the result says.
 */
import type {
  LoopFn,
  LoopOptions,
  LoopResult,
  StopReason,
  Step,
} from "./types.js";
import { createStep } from "../step/index.js";
import {
  fireOnStart,
  fireOnStep,
  fireOnStop,
  fireOnError,
  fireOnComplete,
} from "../hooks/index.js";
import {
  delay,
  stableHash,
  DEFAULT_MAX_ITERATIONS,
  DEFAULT_STAGNATION_THRESHOLD,
} from "../utils/index.js";

/**
 * Internal coordination flags used by the controller (pause/resume/stop).
 */
export interface RunnerCoordination {
  isPaused(): boolean;
  /** Returns a promise that resolves when the loop is no longer paused. */
  waitWhilePaused(signal: AbortSignal): Promise<void>;
  /** Set externally by controller.stop(). */
  externallyStopped(): { stopped: boolean; reason?: string };
}

/**
 * No-op coordination — used when running outside a controller.
 */
const noopCoordination: RunnerCoordination = {
  isPaused: () => false,
  waitWhilePaused: async () => {},
  externallyStopped: () => ({ stopped: false }),
};

export async function runLoop<TState extends Record<string, unknown>, TData>(
  fn: LoopFn<TState, TData>,
  options: LoopOptions<TState, TData> = {},
  coordination: RunnerCoordination = noopCoordination,
): Promise<LoopResult<TState>> {
  const startTime = Date.now();

  // --- Setup: state, abort wiring, internal flags ---------------------

  // Shallow copy of initial state so callers' objects aren't mutated.
  // We don't deep-clone because users may intentionally pass live references
  // (e.g. shared memory arrays for agents).
  const state = { ...(options.initialState ?? ({} as TState)) } as TState;

  const maxIterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const stagnationThreshold = options.stagnationThreshold ?? DEFAULT_STAGNATION_THRESHOLD;

  // Internal abort controller — single source of truth for "should we stop".
  const abortController = new AbortController();

  // Wire up the external signal: if the user passed one and it aborts, we
  // abort our internal controller. We also propagate aborts that already
  // happened.
  let externalAbortHandler: (() => void) | null = null;
  if (options.signal) {
    if (options.signal.aborted) {
      abortController.abort();
    } else {
      externalAbortHandler = () => {
        stopRequested = true;
        stopReason = stopReason ?? "aborted";
        abortController.abort();
      };
      options.signal.addEventListener("abort", externalAbortHandler, { once: true });
    }
  }

  // Timeout: schedule abort after `timeout` ms. We track the timer so we can
  // cancel it on early termination.
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  if (options.timeout && options.timeout > 0 && Number.isFinite(options.timeout)) {
    timeoutHandle = setTimeout(() => {
      if (!stopRequested) {
        stopRequested = true;
        stopReason = "timeout";
      }
      abortController.abort();
    }, options.timeout);
    // In Node, unref the timer so it doesn't keep the process alive on its own.
    const handle = timeoutHandle as unknown as { unref?: () => void };
    if (typeof handle.unref === "function") {
      handle.unref();
    }
  }

  // Internal stop tracking. `stopRequested` flips true when *anything* asks
  // the loop to stop; `stopReason` records the *first* such cause.
  let stopRequested = false;
  let stopReason: StopReason | null = null;
  let stopDetail: string | undefined;

  const requestStop = (reason: StopReason, detail?: string): void => {
    if (stopRequested) return;
    stopRequested = true;
    stopReason = reason;
    stopDetail = detail;
    if (!abortController.signal.aborted) abortController.abort();
  };

  // --- Stagnation detection (ai mode) ---------------------------------
  // We track hashes of the data passed via step.next(). If the same hash
  // appears `stagnationThreshold` times in a row, we stop with reason
  // "stagnation". This catches the classic "agent emits the same thought
  // forever" failure mode.
  let lastHash: string | null = null;
  let repeatCount = 0;

  // --- Lifecycle: onStart ---------------------------------------------
  try {
    await fireOnStart(options);
  } catch (e) {
    cleanup();
    const result: LoopResult<TState> = {
      iterations: 0,
      reason: "error",
      detail: "onStart hook threw",
      state,
      elapsedMs: Date.now() - startTime,
      error: e,
    };
    // We don't fire onComplete here because onStart failing means the loop
    // never really started. We also don't fire onStop — there was nothing
    // to stop.
    throw e;
  }

  // --- Main loop ------------------------------------------------------
  let iteration = 0;
  let nextData: TData | undefined = undefined;
  let loopError: unknown = undefined;

  try {
    while (true) {
      // Check externally-set stop (controller.stop) before doing anything.
      const ext = coordination.externallyStopped();
      if (ext.stopped && !stopRequested) {
        requestStop("controller_stop", ext.reason);
      }

      // Pause handling: if paused, wait until resumed (or until aborted).
      if (coordination.isPaused() && !stopRequested) {
        await coordination.waitWhilePaused(abortController.signal);
      }

      // After a pause, re-check stop conditions before continuing.
      if (stopRequested) break;
      if (abortController.signal.aborted) break;

      // Hard cap on iterations — safety net.
      if (iteration >= maxIterations) {
        requestStop("max_iterations", `Reached cap of ${maxIterations}`);
        break;
      }

      // Build the step object for this iteration. The internals object
      // bridges user actions (step.stop, step.next) into our control state.
      const currentData = nextData;
      nextData = undefined;

      let stepStopRequested = false;
      let stepStopReasonText: string | undefined;
      let stepNextData: TData | undefined = undefined;

      const step = createStep<TState, TData>(
        iteration,
        state,
        abortController.signal,
        currentData,
        {
          requestStop: (r?: string) => {
            stepStopRequested = true;
            stepStopReasonText = r;
          },
          setNextData: (d: TData) => {
            stepNextData = d;
          },
          isStopped: () => stepStopRequested || stopRequested,
        },
      );

      // onStep hook fires before the iteration body. Errors here count as
      // loop errors and go through the same retry/onError path as the body.
      let attempt = 0;
      const maxAttempts = (options.retry ?? 0) + 1;
      let succeeded = false;
      let lastError: unknown;

      while (attempt < maxAttempts && !succeeded) {
        try {
          if (attempt === 0) {
            // Only fire onStep on the first attempt — retries are
            // re-executions of the body, not re-entries of the iteration.
            await fireOnStep(options, step);
          }
          await fn(step);
          succeeded = true;
        } catch (err) {
          lastError = err;
          attempt += 1;
          if (attempt >= maxAttempts) {
            // Out of retries — defer to onError to decide whether to
            // suppress (continue) or propagate (terminate the loop).
            const suppressed = await fireOnError(options, err, step);
            if (suppressed) {
              succeeded = true; // treat as handled, continue loop
              lastError = undefined;
            } else {
              // Surface the error and stop the loop.
              loopError = err;
              requestStop("error", err instanceof Error ? err.message : String(err));
            }
          } else {
            // Retry: optionally delay before re-attempting.
            if (options.delay && options.delay > 0) {
              await delay(options.delay, abortController.signal);
            }
            if (abortController.signal.aborted || stopRequested) break;
          }
        }
      }

      if (!succeeded && stopRequested) break;

      // Apply step actions: stop request first, then captured next-data.
      if (stepStopRequested) {
        requestStop("manual", stepStopReasonText);
      }
      if (stepNextData !== undefined) {
        nextData = stepNextData;
      }

      iteration += 1;

      // If we just errored and weren't suppressed, exit.
      if (loopError !== undefined) break;

      // Stagnation check: only when ai mode is on and we have data flowing.
      if (options.ai && stepNextData !== undefined) {
        const hash = stableHash(stepNextData);
        if (hash === lastHash) {
          repeatCount += 1;
          if (repeatCount >= stagnationThreshold) {
            requestStop(
              "stagnation",
              `Output unchanged for ${stagnationThreshold} consecutive iterations`,
            );
            break;
          }
        } else {
          lastHash = hash;
          repeatCount = 1;
        }
      }

      // Stop predicate: evaluated *after* the iteration body so users can
      // inspect freshly-mutated state. The condition runs against the same
      // step object the user just used.
      if (options.stop) {
        try {
          const shouldStop = await options.stop(step);
          if (shouldStop) {
            requestStop("stop_condition");
            break;
          }
        } catch (err) {
          // A throwing stop predicate is a programmer error — surface it.
          loopError = err;
          requestStop("error", err instanceof Error ? err.message : String(err));
          break;
        }
      }

      // Check if anything else flipped the stop flag during the iteration.
      if (stopRequested || abortController.signal.aborted) break;

      // Inter-iteration delay.
      if (options.delay && options.delay > 0) {
        await delay(options.delay, abortController.signal);
        if (stopRequested || abortController.signal.aborted) break;
      }
    }
  } catch (err) {
    // Catches anything that escaped our inner handlers — e.g. a hook that
    // threw outside the body's try/catch.
    loopError = err;
    if (!stopRequested) requestStop("error", err instanceof Error ? err.message : String(err));
  } finally {
    cleanup();
  }

  // --- Finalize -------------------------------------------------------
  // If the loop exited cleanly without any stop being requested (e.g. the
  // user's body returned but nothing flagged stop), classify as completed.
  if (!stopReason) {
    stopReason = "completed";
  }

  const result: LoopResult<TState> = {
    iterations: iteration,
    reason: stopReason,
    detail: stopDetail,
    state,
    elapsedMs: Date.now() - startTime,
    error: loopError,
  };

  // Hooks at the end. We fire onStop first (matches the "stop event"
  // semantics) then onComplete with the full result.
  try {
    await fireOnStop(options, stopReason, stopDetail);
  } catch {
    // Hook failures during teardown are intentionally swallowed — the loop
    // is over and the user already has their result.
  }
  try {
    await fireOnComplete(options, result);
  } catch {
    /* see above */
  }

  // If the body errored, throw it after hooks have run. This gives users
  // the standard "await throws" behavior, while still letting onError /
  // onStop / onComplete fire for observability.
  if (loopError !== undefined) {
    throw loopError;
  }

  return result;

  function cleanup(): void {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }
    if (externalAbortHandler && options.signal) {
      options.signal.removeEventListener("abort", externalAbortHandler);
      externalAbortHandler = null;
    }
  }
}

// Re-export Step type alias for convenience.
export type { Step };
