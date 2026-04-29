/**
 * Loop controller — provides external control over a running loop.
 *
 * Usage:
 *   const c = loopx.controller();
 *   const promise = c.run(async (step) => { ... });
 *   c.pause();   // halts before the next iteration
 *   c.resume();  // continues
 *   c.stop();    // terminates with reason "controller_stop"
 *
 * The controller is single-use per run() call but you can call run() again
 * after a previous run completes (paused state is reset).
 */
import type {
  LoopController,
  LoopFn,
  LoopOptions,
  LoopResult,
} from "../core/types.js";
import type { RunnerCoordination } from "../core/runner.js";
import { runLoop } from "../core/runner.js";

export function createController<
  TState extends Record<string, unknown> = Record<string, unknown>,
  TData = unknown,
>(): LoopController<TState, TData> {
  let paused = false;
  let running = false;
  let stopFlag: { stopped: boolean; reason?: string } = { stopped: false };

  // Resolvers for any pending waitWhilePaused() calls. When resume() is
  // called, we drain this list so any waiters wake up immediately.
  let pauseWaiters: Array<() => void> = [];

  const coordination: RunnerCoordination = {
    isPaused: () => paused,
    waitWhilePaused: (signal: AbortSignal) => {
      if (!paused) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const onResume = (): void => resolve();
        const onAbort = (): void => {
          // Remove from waiters list so we don't double-resolve later.
          pauseWaiters = pauseWaiters.filter((w) => w !== onResume);
          resolve();
        };
        pauseWaiters.push(onResume);
        if (signal.aborted) {
          onAbort();
        } else {
          signal.addEventListener("abort", onAbort, { once: true });
        }
      });
    },
    externallyStopped: () => stopFlag,
  };

  const controller: LoopController<TState, TData> = {
    async run(fn: LoopFn<TState, TData>, options?: LoopOptions<TState, TData>): Promise<LoopResult<TState>> {
      if (running) {
        throw new Error("Controller is already running a loop. Wait for it to finish before calling run() again.");
      }
      running = true;
      paused = false;
      stopFlag = { stopped: false };
      pauseWaiters = [];
      try {
        return await runLoop<TState, TData>(fn, options, coordination);
      } finally {
        running = false;
        paused = false;
        // Resolve any leftover pause waiters so they don't hang forever
        // in pathological cases (shouldn't happen in normal flow).
        const drain = pauseWaiters;
        pauseWaiters = [];
        for (const w of drain) w();
      }
    },
    pause(): void {
      if (!running) return;
      paused = true;
    },
    resume(): void {
      if (!paused) return;
      paused = false;
      const drain = pauseWaiters;
      pauseWaiters = [];
      for (const w of drain) w();
    },
    stop(reason?: string): void {
      stopFlag = { stopped: true, reason };
      // If we're paused, also wake any waiters so the loop body can
      // observe the stop and exit.
      if (paused) {
        paused = false;
        const drain = pauseWaiters;
        pauseWaiters = [];
        for (const w of drain) w();
      }
    },
    get paused() {
      return paused;
    },
    get running() {
      return running;
    },
  };

  return controller;
}
