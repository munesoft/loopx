// All the lifecycle hooks — useful for observability and tracing.
//
// Run: node examples/07-hooks.mjs

import loopx from "../dist/index.js";

await loopx(
  async (step) => {
    if (step.iteration >= 2) step.stop();
  },
  {
    onStart:    ()              => console.log("[hook] onStart"),
    onStep:     (step)          => console.log(`[hook] onStep   iteration=${step.iteration}`),
    onStop:     (reason, detail)=> console.log(`[hook] onStop   reason=${reason} detail=${detail ?? ""}`),
    onComplete: (result)        => console.log(`[hook] onComplete iterations=${result.iterations} elapsedMs=${result.elapsedMs}`),
  },
);
