// State + stop predicate — accumulate work until a threshold is hit.
//
// Run: node examples/02-state.mjs

import loopx from "../dist/index.js";

const result = await loopx(
  async (step) => {
    const reward = Math.floor(Math.random() * 20);
    step.state.score += reward;
    step.state.history.push({ iteration: step.iteration, reward });
  },
  {
    initialState: { score: 0, history: [] },
    stop: (step) => step.state.score >= 100,
    maxIterations: 50,
  },
);

console.log("final score:    ", result.state.score);
console.log("iterations:     ", result.iterations);
console.log("stop reason:    ", result.reason);
console.log("history length: ", result.state.history.length);
