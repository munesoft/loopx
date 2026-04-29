// AI agent loop — uses ai mode to detect a stagnant agent that keeps
// emitting the same response.
//
// Run: node examples/03-ai-agent.mjs

import loopx from "../dist/index.js";

// A fake "agent" that gets stuck saying the same thing after iteration 3.
async function fakeAgent(state) {
  await new Promise((r) => setTimeout(r, 20));
  if (state.turn < 3) {
    return { text: `thought-${state.turn}`, done: false };
  }
  // Stuck — same output every turn.
  return { text: "I cannot proceed", done: false };
}

const result = await loopx(
  async (step) => {
    step.state.turn = (step.state.turn ?? 0) + 1;
    const reply = await fakeAgent(step.state);
    console.log(`  turn ${step.iteration}: ${reply.text}`);
    if (reply.done) step.stop();
    step.next(reply); // ai mode hashes this for stagnation detection
  },
  {
    ai: true,
    stagnationThreshold: 3,
    maxIterations: 50,
    initialState: { turn: 0 },
    onStop: (reason, detail) => console.log(`\nloop stopped: ${reason} (${detail ?? "no detail"})`),
  },
);

console.log("\nresult.reason:    ", result.reason);
console.log("result.iterations:", result.iterations);
