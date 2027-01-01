/**
 * Import checks for tests, Node only:
 * - `expectImportPure`: importing modules from a bare environment observes nothing.
 * - `runtimeImportGraph`: the local files and packages a module reaches at run time, for a
 *   browser-safety check (an API contract must reach no server code).
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { TS_ERROR_CODES, TsError } from './errors.js';

/** Options for {@link expectImportPure}. */
export type ImportPurityOptions = {
  /** Subprocess runtime binary (default `'bun'`). */
  readonly runtime?: string;
  /** Kill the subprocess after this long (default 60s). */
  readonly timeoutMs?: number;
  /**
   * Extra environment variables for the subprocess, merged over the scrubbed
   * base. Use sparingly — every var added here is a purity exemption.
   */
  readonly env?: Readonly<Record<string, string>>;
};

const SENTINEL = 'ARKI_IMPORT_PURE';

/**
 * Assert the composition doctrine's import-purity contract: importing the
 * given modules must succeed from a bare checkout with a scrubbed
 * environment (only `PATH`/`HOME` for the runtime itself).
 *
 * `NODE_ENV=development` is set deliberately — env validation is NOT
 * skipped in development, so laziness (not a skip flag) is what must make
 * the import pass. Any module-scope observation anywhere in the import
 * chain (an eager `createEnv`, a connection ping, a `process.exit`) fails
 * loudly with the subprocess output attached.
 *
 * Framework-agnostic: throws on violation, so it fails the test under any
 * runner. Typical use, from a vitest file:
 *
 * ```ts
 * it('imports the full library surface with an empty environment', () => {
 *   expectImportPure(['../api.ts', '../db.ts'].map(p => fileURLToPath(new URL(p, import.meta.url))));
 * });
 * ```
 */
export function expectImportPure(entryPaths: readonly string[], options: ImportPurityOptions = {}): void {
  if (entryPaths.length === 0) {
    throw new TsError(
      TS_ERROR_CODES.noEntryPaths,
      'expectImportPure: no entry paths given — the assertion would be vacuous.',
      'Pass at least one absolute path of a module to import.',
    );
  }

  const script =
    entryPaths.map(path => `await import(${JSON.stringify(path)});`).join(' ') +
    ` console.log(${JSON.stringify(SENTINEL)});`;

  const result = spawnSync(options.runtime ?? 'bun', ['-e', script], {
    env: {
      // The bare minimum for the runtime itself — nothing app-shaped.
      // eslint-disable-next-line turbo/no-undeclared-env-vars -- deliberately reading the host env to construct the scrubbed subprocess env
      PATH: process.env['PATH'] ?? '',
      // eslint-disable-next-line turbo/no-undeclared-env-vars -- same
      HOME: process.env['HOME'] ?? '',
      NODE_ENV: 'development',
      ...options.env,
    },
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 60_000,
  });

  const detail = `\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`;
  if (result.error) {
    throw new TsError(
      TS_ERROR_CODES.runtimeFailed,
      `expectImportPure: subprocess failed to run: ${result.error.message}${detail}`,
      'Install the runtime or put it on PATH, or raise timeoutMs.',
      { cause: result.error },
    );
  }
  if (/error|Invalid environment/i.test(result.stderr)) {
    throw new TsError(
      TS_ERROR_CODES.importNotPure,
      `expectImportPure: import observed the environment or threw.${detail}`,
      'Move the module-scope work the output names behind once or lazyObject.',
    );
  }
  if (!result.stdout.includes(SENTINEL) || result.status !== 0) {
    throw new TsError(
      TS_ERROR_CODES.importIncomplete,
      `expectImportPure: import did not complete cleanly (exit ${String(result.status)}).${detail}`,
      'Remove the process.exit or the hanging work at module scope.',
    );
  }
}

/** What {@link runtimeImportGraph} finds. */
export type RuntimeImportGraph = {
  /** Absolute paths of the local source files reached, the entry first. */
  readonly files: readonly string[];
  /** The bare specifiers imported (`zod`, `@orpc/contract`, `node:fs`), each once. */
  readonly packages: readonly string[];
};

/**
 * Runtime import specifiers of a source file. `import type` / `export type` statements are
 * skipped: they vanish at build time, so they cannot pull anything in. Comments go first;
 * then each `;`-separated statement that starts with `import` / `export` and ends in
 * `from '…'` (or is a bare `import '…'`) is an import.
 */
function runtimeImports(file: string): string[] {
  const code = readFileSync(file, 'utf8')
    .replaceAll(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll(/^\s*\/\/.*$/gm, '');
  return code
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => /^(?:import|export)\b/.test(statement) && !/^(?:import|export) type\b/.test(statement))
    .flatMap((statement) => {
      // `from '…'`, or a bare `import '…'` — not `export const voice = 'nova'`.
      const specifier = /(?:\bfrom\s*|^import\s*)["']([^"']+)["']$/.exec(statement)?.[1];
      return specifier === undefined ? [] : [specifier];
    });
}

function resolveLocal(from: string, specifier: string): string {
  const base = path.resolve(path.dirname(from), specifier);
  const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
    (candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate),
  );
  if (found === undefined) {
    throw new TsError(
      TS_ERROR_CODES.unresolvedImport,
      `runtimeImportGraph: cannot resolve ${specifier} from ${from}`,
      'Fix the import path, or add the missing file.',
    );
  }
  return found;
}

/**
 * Walk the runtime import graph of a TypeScript module: every local file it reaches through
 * relative imports, and every package it imports on the way. Type-only imports are not
 * followed. A test then checks the result against an allow-list, for example that an API
 * contract the browser imports reaches no table, no server package and no Node built-in:
 *
 * ```ts
 * const { files, packages } = runtimeImportGraph(fileURLToPath(new URL('../rpc.ts', import.meta.url)));
 * expect(packages.filter(name => !BROWSER_PACKAGES.has(name))).toEqual([]);
 * ```
 *
 * It reads source text, it does not run it. An import it cannot resolve throws.
 */
export function runtimeImportGraph(entryPath: string): RuntimeImportGraph {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [path.resolve(entryPath)];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (files.has(file)) continue;
    files.add(file);
    for (const specifier of runtimeImports(file)) {
      if (specifier.startsWith('.')) queue.push(resolveLocal(file, specifier));
      else packages.add(specifier);
    }
  }
  return { files: [...files], packages: [...packages] };
}
