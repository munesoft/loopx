// Smoke test for the CJS build — verifies the documented usage shape works.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const loopx = require("../dist/index.cjs");
const { controller } = require("../dist/index.cjs");

test("CJS: require returns the loopx function directly", async () => {
  assert.equal(typeof loopx, "function");
  const result = await loopx(async (step) => {
    if (step.iteration >= 2) step.stop();
  });
  assert.equal(result.iterations, 3);
});

test("CJS: named controller export works", async () => {
  assert.equal(typeof controller, "function");
  const c = controller();
  const result = await c.run(async (step) => {
    if (step.iteration >= 1) step.stop();
  });
  assert.equal(result.iterations, 2);
});

test("CJS: loopx.controller static works", async () => {
  assert.equal(typeof loopx.controller, "function");
  const c = loopx.controller();
  assert.equal(typeof c.pause, "function");
});

test("CJS: .default points back to the function", () => {
  assert.equal(loopx.default, loopx);
});
