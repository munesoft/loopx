/**
 * Build the CommonJS bundle.
 *
 * We use esbuild directly here (esbuild ships as a tsup dependency) so we
 * have control over how the entry is wrapped. The default tsup CJS output
 * emits `exports.default = loopx`, which forces CJS consumers to write
 * `require("@munesoft/loopx").default`. Instead, we want:
 *
 *     const loopx = require("@munesoft/loopx");
 *     loopx.controller();          // works
 *     const { controller } = ...;  // also works
 *
 * To get that shape, we build the source as CJS, then append a footer that
 * reassigns `module.exports` to the callable while keeping all named exports
 * accessible as properties.
 */
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, "..");
const outFile = resolve(projectRoot, "dist/index.cjs");

await build({
  entryPoints: [resolve(projectRoot, "src/index.ts")],
  outfile: outFile,
  format: "cjs",
  platform: "neutral",
  target: ["es2020"],
  bundle: true,
  treeShaking: true,
  sourcemap: false,
  minify: false,
  // No external deps — package is zero-dependency.
});

// Append a small footer that reshapes module.exports.
// At this point the file already has `exports.default = ...`, `exports.controller = ...`,
// and `exports.loopx = ...`. We replace `module.exports` with the loopx
// function and re-attach the named exports as properties.
const original = readFileSync(outFile, "utf8");
const footer = `
// --- @munesoft/loopx CJS shape footer ----------------------------------
// Make module.exports the loopx function so \`const loopx = require(...)\`
// works naturally, while keeping named exports accessible as properties.
{
  const __loopx = module.exports.default || module.exports.loopx;
  if (typeof __loopx === "function") {
    const __named = module.exports;
    module.exports = __loopx;
    for (const __k of Object.keys(__named)) {
      if (__k !== "default") module.exports[__k] = __named[__k];
    }
    module.exports.default = __loopx;
  }
}
`;

writeFileSync(outFile, original + footer, "utf8");

// Also write a matching .d.cts file that re-exports the .d.ts types.
const dctsContent = `export * from "./index.js";
export { default } from "./index.js";
import loopxDefault from "./index.js";
declare const loopx: typeof loopxDefault & { default: typeof loopxDefault };
export = loopx;
`;
writeFileSync(resolve(projectRoot, "dist/index.d.cts"), dctsContent, "utf8");

console.log("CJS bundle built:", outFile);
