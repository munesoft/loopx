import { defineConfig } from "tsup";

// We let tsup build the ESM bundle and the .d.ts files. The CJS bundle is
// produced separately by `scripts/build-cjs.mjs` so we can shape it as a
// `module.exports = loopx` callable rather than `exports.default = loopx`.
// That keeps the documented `const loopx = require("@munesoft/loopx")` form
// working naturally in CommonJS.
export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm"],
  dts: true,
  clean: true,
  treeshake: true,
  splitting: false,
  sourcemap: false,
  minify: false,
  outExtension() {
    return { js: ".js" };
  },
});
