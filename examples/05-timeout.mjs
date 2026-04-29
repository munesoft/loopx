// Timeout + external AbortSignal — two ways to bound a long-running loop.
//
// Run: node examples/05-timeout.mjs

import loopx from "../dist/index.js";

console.log("--- timeout option ---");
const r1 = await loopx(
  async () => {
    await new Promise((r) => setTimeout(r, 30));
  },
  { timeout: 150, maxIterations: 1000 },
);
console.log("stopped:", r1.reason, "after", r1.iterations, "iterations");

console.log("\n--- external AbortSignal ---");
const ac = new AbortController();
setTimeout(() => ac.abort(), 100);

const r2 = await loopx(
  async (step) => {
    if (step.signal.aborted) return;
    await new Promise((r) => setTimeout(r, 25));
  },
  { signal: ac.signal, maxIterations: 1000 },
);
console.log("stopped:", r2.reason, "after", r2.iterations, "iterations");
