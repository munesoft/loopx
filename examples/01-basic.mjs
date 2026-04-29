// Basic loop — stops manually after a fixed number of iterations.
//
// Run: node examples/01-basic.mjs

import loopx from "../dist/index.js";

const result = await loopx(async (step) => {
  console.log(`iteration ${step.iteration}`);
  if (step.iteration === 4) step.stop();
});

console.log("\nresult:", result);
