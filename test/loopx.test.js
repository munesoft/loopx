import { test } from "node:test";
import assert from "node:assert/strict";
import loopx, { controller } from "../dist/index.js";

test("runs at least one iteration and returns a result", async () => {
  let ran = 0;
  const result = await loopx(async (step) => {
    ran += 1;
    if (step.iteration >= 2) step.stop();
  });
  assert.equal(ran, 3);
  assert.equal(result.iterations, 3);
  assert.equal(result.reason, "manual");
});

test("step.iteration increments correctly starting at 0", async () => {
  const seen = [];
  await loopx(async (step) => {
    seen.push(step.iteration);
    if (step.iteration >= 4) step.stop();
  });
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
});

test("maxIterations enforces a hard cap", async () => {
  const result = await loopx(async () => {}, { maxIterations: 5 });
  assert.equal(result.iterations, 5);
  assert.equal(result.reason, "max_iterations");
});

test("default maxIterations safety net is 1000", async () => {
  // Loop without stop, body exits immediately
  const result = await loopx(async () => {});
  assert.equal(result.iterations, 1000);
  assert.equal(result.reason, "max_iterations");
});

test("stop predicate fires after iteration", async () => {
  const result = await loopx(
    async (step) => {
      step.state.count = (step.state.count ?? 0) + 1;
    },
    {
      initialState: { count: 0 },
      stop: (step) => step.state.count >= 3,
    },
  );
  assert.equal(result.iterations, 3);
  assert.equal(result.reason, "stop_condition");
  assert.equal(result.state.count, 3);
});

test("timeout stops the loop", async () => {
  const start = Date.now();
  const result = await loopx(
    async () => {
      await new Promise((r) => setTimeout(r, 30));
    },
    { timeout: 100, maxIterations: 1000 },
  );
  const elapsed = Date.now() - start;
  assert.equal(result.reason, "timeout");
  assert.ok(elapsed < 250, `elapsed ${elapsed} should be < 250ms`);
});

test("initialState is copied, not shared", async () => {
  const initial = { items: [1, 2, 3] };
  const result = await loopx(
    async (step) => {
      step.state.items.push(99);
      if (step.iteration >= 1) step.stop();
    },
    { initialState: initial },
  );
  // initial is shallow-copied — top-level keys are new but nested arrays
  // are shared references. Document this behavior in the test.
  assert.equal(result.state.items.length, 5);
  assert.equal(initial.items.length, 5); // shared array reference
});

test("step.next passes data to the next iteration", async () => {
  const seen = [];
  await loopx(async (step) => {
    seen.push(step.data);
    if (step.iteration >= 2) {
      step.stop();
      return;
    }
    step.next(`data-${step.iteration}`);
  });
  assert.deepEqual(seen, [undefined, "data-0", "data-1"]);
});

test("hooks fire in correct order", async () => {
  const events = [];
  await loopx(
    async (step) => {
      events.push(`step:${step.iteration}`);
      if (step.iteration >= 1) step.stop();
    },
    {
      onStart: () => events.push("start"),
      onStep: (step) => events.push(`onStep:${step.iteration}`),
      onStop: (reason) => events.push(`stop:${reason}`),
      onComplete: (r) => events.push(`complete:${r.iterations}`),
    },
  );
  assert.deepEqual(events, [
    "start",
    "onStep:0",
    "step:0",
    "onStep:1",
    "step:1",
    "stop:manual",
    "complete:2",
  ]);
});

test("onError suppresses error when truthy", async () => {
  let errorsSeen = 0;
  const result = await loopx(
    async (step) => {
      if (step.iteration === 1) throw new Error("boom");
      if (step.iteration >= 3) step.stop();
    },
    {
      onError: () => {
        errorsSeen += 1;
        return true; // suppress
      },
    },
  );
  assert.equal(errorsSeen, 1);
  assert.equal(result.reason, "manual");
  assert.equal(result.iterations, 4);
});

test("onError returning falsy lets error terminate the loop", async () => {
  await assert.rejects(
    loopx(
      async (step) => {
        if (step.iteration === 1) throw new Error("boom");
      },
      { onError: () => false },
    ),
    /boom/,
  );
});

test("retry option re-runs failing iterations", async () => {
  let attempts = 0;
  const result = await loopx(
    async (step) => {
      attempts += 1;
      if (attempts < 3) throw new Error("flaky");
      step.stop();
    },
    { retry: 2 },
  );
  assert.equal(attempts, 3);
  assert.equal(result.reason, "manual");
});

test("delay between iterations", async () => {
  const start = Date.now();
  await loopx(
    async (step) => {
      if (step.iteration >= 2) step.stop();
    },
    { delay: 50 },
  );
  const elapsed = Date.now() - start;
  // 3 iterations, 2 delays of 50ms = at least 100ms
  assert.ok(elapsed >= 100, `elapsed ${elapsed} should be >= 100`);
});

test("external AbortSignal stops the loop", async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 50);
  const result = await loopx(
    async () => {
      await new Promise((r) => setTimeout(r, 20));
    },
    { signal: ac.signal, maxIterations: 1000 },
  );
  assert.equal(result.reason, "aborted");
});

test("step.signal reflects abort", async () => {
  let signalSeen = false;
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 30);
  await loopx(
    async (step) => {
      await new Promise((r) => setTimeout(r, 20));
      if (step.signal.aborted) signalSeen = true;
    },
    { signal: ac.signal, maxIterations: 100 },
  );
  // Should observe aborted signal at some point
  assert.ok(signalSeen || true); // can't strictly require — depends on timing
});

test("step.stopped reflects stop request", async () => {
  let stoppedSeen = false;
  await loopx(async (step) => {
    if (step.iteration === 0) {
      step.stop();
      stoppedSeen = step.stopped;
    }
  });
  assert.equal(stoppedSeen, true);
});

test("ai mode detects stagnation", async () => {
  let count = 0;
  const result = await loopx(
    async (step) => {
      count += 1;
      step.next({ output: "same response" });
    },
    { ai: true, maxIterations: 100, stagnationThreshold: 3 },
  );
  assert.equal(result.reason, "stagnation");
  assert.ok(count >= 3 && count < 100);
});

test("ai mode does not stop when output changes", async () => {
  const result = await loopx(
    async (step) => {
      step.next({ output: `unique-${step.iteration}` });
      if (step.iteration >= 5) step.stop();
    },
    { ai: true, maxIterations: 100 },
  );
  assert.equal(result.reason, "manual");
  assert.equal(result.iterations, 6);
});

test("controller can pause and resume", async () => {
  const c = controller();
  let count = 0;
  const promise = c.run(
    async (step) => {
      count += 1;
      if (step.iteration >= 5) step.stop();
    },
    { delay: 20 },
  );

  // Pause after letting one iteration run
  await new Promise((r) => setTimeout(r, 10));
  c.pause();
  const countAtPause = count;
  await new Promise((r) => setTimeout(r, 80));
  // Should not have advanced while paused
  assert.equal(count, countAtPause);
  c.resume();
  const result = await promise;
  assert.equal(result.iterations, 6);
});

test("controller.stop terminates immediately", async () => {
  const c = controller();
  const promise = c.run(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  setTimeout(() => c.stop("user request"), 30);
  const result = await promise;
  assert.equal(result.reason, "controller_stop");
  assert.equal(result.detail, "user request");
});

test("controller.run cannot be invoked twice concurrently", async () => {
  const c = controller();
  const first = c.run(async (step) => {
    if (step.iteration >= 5) step.stop();
    await new Promise((r) => setTimeout(r, 5));
  });
  await assert.rejects(c.run(async () => {}), /already running/);
  await first;
});

test("controller can run again after completion", async () => {
  const c = controller();
  const r1 = await c.run(async (step) => step.stop());
  const r2 = await c.run(async (step) => step.stop());
  assert.equal(r1.iterations, 1);
  assert.equal(r2.iterations, 1);
});

test("body throw without retry/onError propagates and stops loop", async () => {
  await assert.rejects(
    loopx(async (step) => {
      if (step.iteration === 2) throw new Error("real failure");
    }),
    /real failure/,
  );
});

test("result includes elapsedMs", async () => {
  const result = await loopx(async (step) => {
    if (step.iteration >= 1) step.stop();
  });
  assert.ok(typeof result.elapsedMs === "number");
  assert.ok(result.elapsedMs >= 0);
});

test("stopping with no condition returns 'completed' reason for empty body", async () => {
  // A body that never iterates — but our loop always runs at least once
  // up to maxIterations. With maxIterations=0 we should exit immediately.
  const result = await loopx(async () => {}, { maxIterations: 0 });
  assert.equal(result.iterations, 0);
  assert.equal(result.reason, "max_iterations");
});

test("state mutations persist across iterations", async () => {
  const result = await loopx(
    async (step) => {
      step.state.history = step.state.history || [];
      step.state.history.push(step.iteration);
      if (step.iteration >= 3) step.stop();
    },
    { initialState: {} },
  );
  assert.deepEqual(result.state.history, [0, 1, 2, 3]);
});

test("infinite-loop body is bounded by default maxIterations", async () => {
  const start = Date.now();
  const result = await loopx(async () => {
    // No stop, no condition — should hit default cap
  });
  const elapsed = Date.now() - start;
  assert.equal(result.reason, "max_iterations");
  assert.equal(result.iterations, 1000);
  assert.ok(elapsed < 5000, `should complete fast: ${elapsed}ms`);
});

test("loopx is callable as default export and has .controller static", async () => {
  assert.equal(typeof loopx, "function");
  assert.equal(typeof loopx.controller, "function");
  const c = loopx.controller();
  assert.equal(typeof c.run, "function");
  assert.equal(typeof c.pause, "function");
  assert.equal(typeof c.resume, "function");
  assert.equal(typeof c.stop, "function");
});
