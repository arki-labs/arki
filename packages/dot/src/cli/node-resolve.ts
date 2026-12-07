/**
 * Bundler-style import resolution for the user's app when the CLI runs under Node.
 *
 * TypeScript apps are written for bundler resolution: a relative import has no
 * extension (`./core/auth/config`), names a folder (`./units` for
 * `./units/index.ts`), or names the `.js` output of a `.ts` file. Node strips
 * types from `.ts` files on its own, but its ESM resolver wants the exact file,
 * so such an import fails with `ERR_MODULE_NOT_FOUND`. Bun resolves them itself.
 *
 * `registerExtensionlessImports` adds one synchronous resolve hook
 * (`module.registerHooks`, Node 22.15+ / 23.5+). The hook only acts after
 * Node's own resolution fails, only for a relative specifier inside a `file:`
 * module, and only when a candidate file exists. A resolution that already
 * works never changes, so the hook stays on for the rest of the process:
 * modules the app imports lazily while it boots resolve the same way.
 *
 * Not covered: tsconfig `paths` aliases (they need the tsconfig `extends`
 * chain; run the CLI under Bun for them).
 */

import { statSync } from 'node:fs';
import nodeModule from 'node:module';
import { fileURLToPath } from 'node:url';

import { getLogger } from '@arki/log';
import { is } from '@arki/schema';
import { z } from 'zod';

const debugResolve = getLogger('arki:dot:cli:resolve');

/** Suffixes tried, in order, after a relative specifier Node could not find. */
const SUFFIXES = ['.ts', '.tsx', '.mts', '.js', '.mjs', '/index.ts', '/index.tsx', '/index.mts', '/index.js', '/index.mjs'];

/** The TypeScript sources a `.js` / `.mjs` specifier stands for. */
const SOURCES_OF_OUTPUT = new Map([
  ['.js', ['.ts', '.tsx']],
  ['.mjs', ['.mts']],
]);

/** Node's codes for "no file at this specifier": the only failures the hook retries. */
const notFoundSchema = z.object({ code: z.enum(['ERR_MODULE_NOT_FOUND', 'ERR_UNSUPPORTED_DIR_IMPORT']) });

/**
 * The fix for each way Node's type stripping refuses a file the hook found.
 * A refused file is reported in `dot.app_import_failed` `.data.causeRemediation`.
 */
const NODE_TYPESCRIPT_FIXES = new Map([
  [
    'ERR_UNKNOWN_FILE_EXTENSION',
    'Node cannot load this file type: JSX in a `.tsx` file, or an asset such as `.css`. Run the CLI under Bun (`bun --bun dot <command>`), or keep such files out of the modules the app file imports.',
  ],
  [
    'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX',
    'Node only strips types; enums, namespaces and parameter properties need a transform. Run the CLI under Bun (`bun --bun dot <command>`), or replace that syntax.',
  ],
  [
    'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING',
    'Node does not strip types inside node_modules. Run the CLI under Bun (`bun --bun dot <command>`), or point the package exports at built JavaScript.',
  ],
]);

const codedErrorSchema = z.object({ code: z.string() });

let hooks: nodeModule.ModuleHooks | undefined;

function isFile(url: URL): boolean {
  return statSync(fileURLToPath(url), { throwIfNoEntry: false })?.isFile() === true;
}

/** The specifiers to try for `specifier`, most likely first. */
function candidates(specifier: string): string[] {
  const tried = SUFFIXES.map(suffix => `${specifier}${suffix}`);
  for (const [output, sources] of SOURCES_OF_OUTPUT) {
    if (!specifier.endsWith(output)) continue;
    const base = specifier.slice(0, -output.length);
    return [...sources.map(source => `${base}${source}`), ...tried];
  }
  return tried;
}

const resolveExtensionless: nodeModule.ResolveHookSync = (specifier, context, nextResolve) => {
  try {
    return nextResolve(specifier, context);
  } catch (error) {
    const parentURL = context.parentURL;
    if (parentURL === undefined || !parentURL.startsWith('file:')) throw error;
    if (!/^\.\.?(?:\/|$)/.test(specifier) || !is(error, notFoundSchema)) throw error;
    const found = candidates(specifier).find(candidate => isFile(new URL(candidate, parentURL)));
    if (found === undefined) throw error;
    debugResolve.debug('resolved {specifier} as {found} from {parentURL}', { specifier, found, parentURL });
    return nextResolve(found, context);
  }
};

/**
 * Turn on bundler-style resolution for relative imports, once per process.
 * Does nothing under Bun (it resolves them itself) or on a Node without
 * `module.registerHooks`, where such imports keep failing as before.
 */
export function registerExtensionlessImports(): void {
  if (hooks !== undefined || process.versions['bun'] !== undefined) return;
  if (typeof nodeModule.registerHooks !== 'function') {
    debugResolve.debug('module.registerHooks is missing (Node {version}); relative imports need extensions', {
      version: process.versions.node,
    });
    return;
  }
  hooks = nodeModule.registerHooks({ resolve: resolveExtensionless });
  debugResolve.debug('registered the extensionless import hook');
}

/** The fix for a file Node's type stripping refused, or `null` for any other error. */
export function nodeTypeScriptFix(error: unknown): string | null {
  if (!is(error, codedErrorSchema)) return null;
  return NODE_TYPESCRIPT_FIXES.get(error.code) ?? null;
}
