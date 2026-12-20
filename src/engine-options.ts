import type { EngineOptions } from './types';

/** The keys of `EngineOptions`; `satisfies` fails the build when one is missing. */
const ENGINE_KEYS = Object.keys({
  memoryLimit: true,
  pathSearchBudget: true,
  historyRetention: true,
  historyRetentionLimit: true,
  planCacheLimit: true,
  pathExpansionLimit: true,
  maxQueryLength: true,
  maxIdentifierLength: true,
  snapshotRetentionLimit: true,
  maxSnapshotBytes: true,
} satisfies Record<keyof EngineOptions, true>) as (keyof EngineOptions)[];

/**
 * The engine settings in `options`, as the WASM `Database` constructor and
 * `importSnapshot` take them: only the keys that are set, or `undefined` when
 * none is, so a database without settings opens exactly as before.
 */
export function engineOptionsOf(options?: EngineOptions): EngineOptions | undefined {
  if (!options) return undefined;
  const picked: Record<string, unknown> = {};
  for (const key of ENGINE_KEYS) {
    if (options[key] !== undefined) picked[key] = options[key];
  }
  return Object.keys(picked).length > 0 ? (picked as EngineOptions) : undefined;
}
