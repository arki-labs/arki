/**
 * `@arki/icons/vite` must turn index imports into per-icon imports without
 * changing what the app sees: same names, same aliases, type names and
 * unknown names left where they were, line count preserved so stack traces
 * still point at the right line. The build test checks the real effect: a
 * server bundle that imports one icon's module and not the whole index.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer } from 'vite';
import { describe, expect, it } from 'vitest';

import { phosphorIconNames, phosphorPerIcon, rewriteIconImports } from './vite';

const icons: ReadonlySet<string> = new Set(['Heart', 'Trash', 'Plus']);
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'vite');

describe('rewriteIconImports', () => {
  it('gives each icon its own import and keeps aliases', () => {
    expect(rewriteIconImports(`import { Heart, Trash as Bin } from '@arki/icons/phosphor';\nrender();`, icons)).toBe(
      `import { Heart } from '@phosphor-icons/react/dist/csr/Heart'; import { Trash as Bin } from '@phosphor-icons/react/dist/csr/Trash';\nrender();`,
    );
  });

  it('maps the Icon-suffixed name to the same module and IconContext to the context module', () => {
    expect(rewriteIconImports(`import { HeartIcon, IconContext } from '@phosphor-icons/react';`, icons)).toBe(
      `import { HeartIcon } from '@phosphor-icons/react/dist/csr/Heart'; import { IconContext } from '@phosphor-icons/react/dist/lib/context';`,
    );
  });

  it('leaves type names, `type` specifiers and unknown names on the original source', () => {
    expect(
      rewriteIconImports(`import { Heart, type IconWeight, IconProps, Sparkle } from '@arki/icons/phosphor';`, icons),
    ).toBe(
      `import { Heart } from '@phosphor-icons/react/dist/csr/Heart'; import { type IconWeight, IconProps, Sparkle } from '@arki/icons/phosphor';`,
    );
  });

  it('keeps the line count of a multi-line import, so later lines keep their numbers', () => {
    const code = `import {\n  Heart,\n  Plus,\n} from "@arki/icons/phosphor";\nconst after = 1;`;
    const out = rewriteIconImports(code, icons);
    expect(out.split('\n').length).toBe(code.split('\n').length);
    expect(out.split('\n').at(-1)).toBe('const after = 1;');
    expect(out).toContain(`import { Heart } from "@phosphor-icons/react/dist/csr/Heart";`);
  });

  it('returns the code unchanged when nothing is an icon import', () => {
    const code = `import { IconContextValue } from '@arki/icons/phosphor';\nimport { Heart } from './local';`;
    expect(rewriteIconImports(code, icons)).toBe(code);
  });

  // Why: the plugin reads every module the app bundles, and file contents are outside text. Many `import {` with no
  // `}`, or a long space run inside a specifier, must cost one pass, not a pass over the rest of the module each.
  it('rewrites a large module of unclosed imports and long space runs in one pass', () => {
    const run = 200_000;
    const flood = 'import {'.repeat(run);
    const code = `import { Heart${' '.repeat(run)}x as H, Trash } from '@arki/icons/phosphor';\n${flood}`;
    const started = performance.now();
    const out = rewriteIconImports(code, icons);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(out.split('\n')[0]).toBe(
      `import { Trash } from '@phosphor-icons/react/dist/csr/Trash'; import { Heart${' '.repeat(run)}x as H } from '@arki/icons/phosphor';`,
    );
    expect(out.endsWith(flood)).toBe(true);
  });
});

describe('phosphorIconNames', () => {
  it('reads the installed Phosphor package: Heart is an icon, HeartIcon is not a module', () => {
    const names = phosphorIconNames();
    expect(names.has('Heart')).toBe(true);
    expect(names.has('HeartIcon')).toBe(false);
    expect(names.size).toBeGreaterThan(1000);
  });
});

describe('phosphorPerIcon in `vite build`', () => {
  it('server bundle imports the icon module, never the Phosphor index', async () => {
    const result = await build({
      root: fixtures,
      configFile: false,
      logLevel: 'silent',
      plugins: [phosphorPerIcon()],
      build: { ssr: 'icon-entry.ts', write: false },
    });
    const outputs = Array.isArray(result) ? result : [result];
    const code = outputs
      .flatMap(output => ('output' in output ? output.output : []))
      .map(chunk => ('code' in chunk ? chunk.code : ''))
      .join('\n');
    expect(code).toMatch(/@phosphor-icons\/react\/dist\/csr\/Heart/);
    expect(code).toMatch(/@phosphor-icons\/react\/dist\/lib\/context/);
    expect(code).not.toMatch(/from\s*["']@phosphor-icons\/react["']/);
  });
});

/**
 * The dev server must know every per-icon module before the first request. A
 * module it meets later is a late discovery: Vite rebuilds its dependency
 * cache under a new version tag, and a tab that is already open loads a second
 * React next to the first. Hooks then fail with "Cannot read properties of null
 * (reading 'useMemoCache')". Avocabo hit this on 2026-11-30.
 */
describe('phosphorPerIcon in `vite dev`', () => {
  // Starts a real Vite dev server and its dependency scan: 1.1 s here, past 5 s on a busy CI runner.
  it('serving a module with an icon discovers no new dependency', { timeout: 30_000 }, async () => {
    const cacheDir = await mkdtemp(path.join(tmpdir(), 'arki-icons-vite-'));
    const server = await createServer({
      root: fixtures,
      configFile: false,
      logLevel: 'silent',
      cacheDir,
      plugins: [phosphorPerIcon()],
      optimizeDeps: { entries: ['icon-entry.ts'] },
      server: { middlewareMode: true, ws: false },
    });
    try {
      const optimizer = server.environments.client.depsOptimizer;
      if (optimizer === undefined) throw new Error('the client environment has no dependency optimizer');
      await optimizer.init();
      await optimizer.scanProcessing;
      // Known at startup: what the scan found and what `optimizeDeps.include` lists, bundled or still queued.
      const knownDeps = (): string[] => [
        ...Object.keys(optimizer.metadata.optimized),
        ...Object.keys(optimizer.metadata.discovered),
      ];
      const atStartup = new Set(knownDeps());
      await server.environments.client.transformRequest('/icon-entry.ts');
      expect(knownDeps().filter(dep => !atStartup.has(dep))).toEqual([]);
      expect(atStartup).toContain('@phosphor-icons/react/dist/csr/Heart');
    } finally {
      await server.close();
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});
