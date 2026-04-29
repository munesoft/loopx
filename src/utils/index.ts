/**
 * Utility helpers for loopx — kept zero-dependency.
 */

/**
 * Promise-based delay that respects an AbortSignal.
 * Resolves immediately if the signal is already aborted.
 */
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) return Promise.resolve();

  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };

    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Stable hash for stagnation detection.
 * Handles primitives, plain objects, arrays, dates. Ignores functions / symbols.
 * Falls back to a string representation on cycles.
 */
export function stableHash(value: unknown): string {
  const seen = new WeakSet<object>();

  const walk = (v: unknown): string => {
    if (v === null) return "null";
    if (v === undefined) return "undefined";
    const t = typeof v;
    if (t === "string") return `s:${v as string}`;
    if (t === "number") return `n:${String(v)}`;
    if (t === "boolean") return `b:${String(v)}`;
    if (t === "bigint") return `i:${String(v)}`;
    if (t === "function" || t === "symbol") return `${t}`;
    if (v instanceof Date) return `d:${v.getTime()}`;
    if (v instanceof RegExp) return `r:${v.toString()}`;

    if (typeof v === "object") {
      const obj = v as object;
      if (seen.has(obj)) return "[cycle]";
      seen.add(obj);

      if (Array.isArray(v)) {
        return `[${v.map(walk).join(",")}]`;
      }

      const keys = Object.keys(v as Record<string, unknown>).sort();
      const entries = keys.map((k) => `${k}:${walk((v as Record<string, unknown>)[k])}`);
      return `{${entries.join(",")}}`;
    }

    return String(v);
  };

  return walk(value);
}

/**
 * Returns true if running in a Node-like environment with `process`.
 * Used only for guarding warnings.
 */
export function hasProcess(): boolean {
  return typeof globalThis !== "undefined" && typeof (globalThis as { process?: unknown }).process !== "undefined";
}

/**
 * Default max iterations — a hard safety net. Loops without an explicit
 * bound still get this cap to avoid runaway agents.
 */
export const DEFAULT_MAX_ITERATIONS = 1000;

/**
 * Default stagnation threshold for ai-mode.
 */
export const DEFAULT_STAGNATION_THRESHOLD = 3;
