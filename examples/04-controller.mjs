// Controller — pause and resume a running loop from outside.
//
// Run: node examples/04-controller.mjs

import { controller } from "../dist/index.js";

const c = controller();

const promise = c.run(
  async (step) => {
    console.log(`  working on chunk ${step.iteration}`);
    if (step.iteration >= 5) step.stop();
  },
  { delay: 200 },
);

setTimeout(() => {
  console.log("[external] pausing...");
  c.pause();
}, 500);

setTimeout(() => {
  console.log("[external] resuming...");
  c.resume();
}, 1500);

const result = await promise;
console.log("\nfinal:", result.reason, "after", result.iterations, "iterations");
