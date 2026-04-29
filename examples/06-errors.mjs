// Error handling — retry + onError suppression.
//
// Run: node examples/06-errors.mjs

import loopx from "../dist/index.js";

let attempts = 0;

const result = await loopx(
  async (step) => {
    attempts += 1;
    // Fail twice, then succeed and stop.
    if (attempts < 3) throw new Error(`flaky on attempt ${attempts}`);
    console.log(`  succeeded on attempt ${attempts}`);
    step.stop();
  },
  {
    retry: 5,
    delay: 100,
    onError: (err, step) => {
      console.log(`  caught error at iteration ${step.iteration}: ${err.message}`);
      // Returning falsy here means "let retry handle it".
    },
  },
);

console.log("\nattempts:        ", attempts);
console.log("result.iterations:", result.iterations);
console.log("result.reason:   ", result.reason);
