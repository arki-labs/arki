/**
 * Unit tests for the pack auditor.
 *
 * Strategy: feed synthetic `NpmPackEntry` fixtures into
 * {@link auditPackEntry} to exercise each rule independently. The
 * higher-level {@link auditPack} (which spawns npm) is exercised through
 * an injected runner so the tests stay deterministic and fast.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  auditPack,
  auditPackEntry,
  DEFAULT_PACK_RULES,
  isSourceDistributedManifest,
  parseShippedSourceMap,
  runNpmPack,
} from './pack';
import type { NpmPackEntry, NpmPackFileEntry, PackAuditContext } from './types';

function makeEntry(files: ReadonlyArray<Partial<NpmPackFileEntry>>): NpmPackEntry {
  const fileEntries: NpmPackFileEntry[] = files.map(f => ({
    path: f.path ?? 'file.js',
    size: f.size ?? 100,
    mode: f.mode ?? 0o644,
  }));
  return {
    id: 'pkg@1.0.0',
    name: 'pkg',
    version: '1.0.0',
    filename: 'pkg-1.0.0.tgz',
    files: fileEntries,
    entryCount: fileEntries.length,
    bundled: [],
    size: 1000,
    unpackedSize: fileEntries.reduce((a, b) => a + b.size, 0),
  };
}

const ctx: PackAuditContext = {
  packageDir: '/tmp/pkg',
  manifest: { name: 'pkg', version: '1.0.0' },
  isSourceDistributed: false,
  sourceMaps: [],
};
const srcCtx: PackAuditContext = { ...ctx, isSourceDistributed: true };

describe('auditPackEntry — happy path', () => {
  it('passes on a well-formed entry (.js, .d.ts, README, LICENSE)', () => {
    const entry = makeEntry([
      { path: 'dist/index.js' },
      { path: 'dist/index.d.ts' },
      { path: 'package.json' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    expect(result.status).toBe('pass');
    expect(result.ruleHits).toHaveLength(0);
  });
});

describe('auditPackEntry — error rules', () => {
  it('flags raw TypeScript when not source-distributed', () => {
    const entry = makeEntry([
      { path: 'src/foo.ts' },
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    expect(result.status).toBe('fail');
    const rawTsHit = result.ruleHits.find(h => h.ruleId === 'no-raw-ts');
    expect(rawTsHit?.severity).toBe('error');
  });

  it('allows raw TypeScript when source-distributed', () => {
    const entry = makeEntry([
      { path: 'src/foo.ts' },
      { path: 'src/foo.d.ts' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, srcCtx);
    const rawTsHit = result.ruleHits.find(h => h.ruleId === 'no-raw-ts');
    expect(rawTsHit).toBeUndefined();
  });

  it('flags .d.ts files as NOT raw TS', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const rawTsHit = result.ruleHits.find(h => h.ruleId === 'no-raw-ts');
    expect(rawTsHit).toBeUndefined();
  });

  it('flags .test.ts files', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.test.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'no-tests');
    expect(hit?.severity).toBe('error');
  });

  it('flags .test-d.ts type-test files', () => {
    // Why: `.test.` never matched `foo.test-d.ts`, so 14 packages shipped their
    // type tests (30 in @arki/journal) with the rule passing.
    const entry = makeEntry([{ path: 'dist/foo.js' }, { path: 'dist/foo.d.ts' }, { path: 'src/foo.test-d.ts' }]);
    const hit = auditPackEntry(entry, srcCtx).ruleHits.find(h => h.ruleId === 'no-tests');
    expect(hit?.reason).toContain('src/foo.test-d.ts');
  });

  it('flags __tests__/ dir entries', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: '__tests__/foo.js' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'no-tests');
    expect(hit?.severity).toBe('error');
  });

  it('no-tests rule allows .tmpl test files inside templates/', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'templates/app-minimal/tests/boot.test.ts.tmpl' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hits = result.ruleHits.filter(h => h.ruleId === 'no-tests');
    expect(hits).toHaveLength(0);
  });

  it('no-tests rule still catches real .test.ts files outside templates/', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'src/foo.test.ts' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hits = result.ruleHits.filter(h => h.ruleId === 'no-tests');
    expect(hits).toHaveLength(1);
  });

  it('no-tests rule catches non-tmpl test files inside templates/', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'templates/foo/tests/boot.test.ts' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hits = result.ruleHits.filter(h => h.ruleId === 'no-tests');
    expect(hits).toHaveLength(1);
  });

  it('flags private docs', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'docs/internal/secret.md' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'no-private-docs');
    expect(hit?.severity).toBe('error');
  });

  it('flags missing compiled JS when not source-distributed', () => {
    const entry = makeEntry([
      { path: 'dist/foo.d.ts' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'requires-compiled');
    expect(hit?.severity).toBe('error');
  });

  it('does not flag missing compiled JS when source-distributed', () => {
    const entry = makeEntry([
      { path: 'src/foo.ts' },
      { path: 'src/foo.d.ts' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, srcCtx);
    const hit = result.ruleHits.find(h => h.ruleId === 'requires-compiled');
    expect(hit).toBeUndefined();
  });

  it('flags missing .d.ts', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'requires-declarations');
    expect(hit?.severity).toBe('error');
  });

  it('flags .env files', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: '.env' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'no-env-files');
    expect(hit?.severity).toBe('error');
  });

  it('flags node_modules leaks', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'dist/node_modules/lib/index.js' },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'no-node-modules');
    expect(hit?.severity).toBe('error');
  });
});

describe('auditPackEntry — warning rules', () => {
  it('warns on files larger than 1MB', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'dist/huge.json', size: 2_000_000 },
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'no-large-files');
    expect(hit?.severity).toBe('warning');
    expect(result.status).toBe('warn');
  });

  it('warns when README is missing', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'requires-readme');
    expect(hit?.severity).toBe('warning');
  });

  it('warns when LICENSE is missing', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'README.md' },
    ]);
    const result = auditPackEntry(entry, ctx);
    const hit = result.ruleHits.find(h => h.ruleId === 'requires-license');
    expect(hit?.severity).toBe('warning');
  });
});

describe('auditPackEntry — status aggregation', () => {
  it('returns "fail" when any error rule hits', () => {
    const entry = makeEntry([
      { path: 'src/foo.ts' }, // raw ts — error
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'huge.bin', size: 2_000_000 }, // warning
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    expect(result.status).toBe('fail');
  });

  it('returns "warn" when only warnings hit', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js' },
      { path: 'dist/foo.d.ts' },
      { path: 'huge.bin', size: 2_000_000 }, // warning
      { path: 'README.md' },
      { path: 'LICENSE' },
    ]);
    const result = auditPackEntry(entry, ctx);
    expect(result.status).toBe('warn');
  });

  it('totals report file count + size correctly', () => {
    const entry = makeEntry([
      { path: 'dist/foo.js', size: 100 },
      { path: 'dist/foo.d.ts', size: 50 },
      { path: 'README.md', size: 10 },
      { path: 'LICENSE', size: 20 },
    ]);
    const result = auditPackEntry(entry, ctx);
    expect(result.totals.fileCount).toBe(4);
    expect(result.totals.unpackedSize).toBe(180);
  });
});

describe('runNpmPack with injected runner', () => {
  it('parses valid npm pack JSON output', async () => {
    const fakeOutput = JSON.stringify([
      {
        id: 'pkg@1.0.0',
        name: 'pkg',
        version: '1.0.0',
        filename: 'pkg-1.0.0.tgz',
        files: [
          { path: 'dist/index.js', size: 100, mode: 0o644 },
          { path: 'dist/index.d.ts', size: 50, mode: 0o644 },
        ],
        entryCount: 2,
        bundled: [],
        size: 1000,
        unpackedSize: 150,
      },
    ]);
    const result = await runNpmPack('/tmp/pkg', {
      runner: () => Promise.resolve({ stdout: fakeOutput, stderr: '', code: 0 }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.entries).toHaveLength(1);
      expect(result.entries[0]?.name).toBe('pkg');
      expect(result.entries[0]?.files).toHaveLength(2);
    }
  });

  it('reports non-zero exit codes as failure', async () => {
    const result = await runNpmPack('/tmp/pkg', {
      runner: () => Promise.resolve({ stdout: '', stderr: 'oops', code: 1 }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('exited with code 1');
  });

  it('reports unparseable JSON as failure', async () => {
    const result = await runNpmPack('/tmp/pkg', {
      runner: () => Promise.resolve({ stdout: 'not json', stderr: '', code: 0 }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('not valid JSON');
  });

  it('reports non-array output as failure', async () => {
    const result = await runNpmPack('/tmp/pkg', {
      runner: () => Promise.resolve({ stdout: '{}', stderr: '', code: 0 }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('not an array');
  });
});

describe('auditPack — end-to-end with injected runner', () => {
  it('produces a pass result for a clean entry', async () => {
    const fakeOutput = JSON.stringify([
      {
        id: 'pkg@1.0.0',
        name: 'pkg',
        version: '1.0.0',
        filename: 'pkg-1.0.0.tgz',
        files: [
          { path: 'dist/index.js', size: 100, mode: 0o644 },
          { path: 'dist/index.d.ts', size: 50, mode: 0o644 },
          { path: 'README.md', size: 10, mode: 0o644 },
          { path: 'LICENSE', size: 20, mode: 0o644 },
        ],
        entryCount: 4,
        bundled: [],
        size: 1000,
        unpackedSize: 180,
      },
    ]);
    const result = await auditPack('/tmp/pkg', {
      manifest: { name: 'pkg', version: '1.0.0' },
      isSourceDistributed: false,
      runner: () => Promise.resolve({ stdout: fakeOutput, stderr: '', code: 0 }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.status).toBe('pass');
      expect(result.result.package.name).toBe('pkg');
    }
  });

  it('surfaces npm pack invocation failures as `ok: false`', async () => {
    const result = await auditPack('/tmp/pkg', {
      manifest: { name: 'pkg', version: '1.0.0' },
      isSourceDistributed: false,
      runner: () => Promise.resolve({ stdout: '', stderr: 'boom', code: 1 }),
    });
    expect(result.ok).toBe(false);
  });
});

describe('map-sources-shipped rule', () => {
  const mapFile = (mapPath: string, map: Record<string, unknown>) => parseShippedSourceMap(mapPath, JSON.stringify(map));
  const shipped = [{ path: 'dist/src/cors.js' }, { path: 'dist/src/cors.js.map' }, { path: 'dist/src/cors.d.ts' }];
  const corsMap = mapFile('dist/src/cors.js.map', { version: 3, sources: ['../../src/cors.ts'], mappings: 'AAAA' });
  const hitOf = (entry: NpmPackEntry, context: PackAuditContext) =>
    auditPackEntry(entry, context).ruleHits.find(h => h.ruleId === 'map-sources-shipped');

  it('fails when a shipped map names a source the package does not ship', () => {
    // Why: @arki/tanstack-start 0.3.2 shipped dist/**/*.js.map pointing at ../../src/*.ts
    // without src/, and every app's Vite dev server warned once per module it loaded.
    const hit = hitOf(makeEntry(shipped), { ...ctx, sourceMaps: [corsMap] });
    expect(hit?.severity).toBe('error');
    expect(hit?.reason).toContain('dist/src/cors.js.map -> src/cors.ts');
  });

  it('passes once the named source ships', () => {
    const entry = makeEntry([...shipped, { path: 'src/cors.ts' }]);
    expect(hitOf(entry, { ...srcCtx, sourceMaps: [corsMap] })).toBeUndefined();
  });

  it('passes when the source text is inlined in sourcesContent', () => {
    // Why: inlineSources is the other valid fix; the consumer then never looks on disk.
    const inlined = mapFile('dist/src/cors.js.map', { sources: ['../../src/cors.ts'], sourcesContent: ['export {};'] });
    expect(hitOf(makeEntry(shipped), { ...ctx, sourceMaps: [inlined] })).toBeUndefined();
  });

  it('ignores URL sources such as webpack:// that no consumer resolves on disk', () => {
    const bundled = mapFile('dist/index.js.map', { sources: ['webpack://pkg/./src/a.ts', 'data:text/plain,x'] });
    expect(hitOf(makeEntry([{ path: 'dist/index.js.map' }]), { ...ctx, sourceMaps: [bundled] })).toBeUndefined();
  });

  it('fails on a shipped .map that is not a readable sourcemap', () => {
    const broken = parseShippedSourceMap('dist/index.js.map', '{ not json');
    expect(hitOf(makeEntry([{ path: 'dist/index.js.map' }]), { ...ctx, sourceMaps: [broken] })?.reason).toContain(
      'not a readable sourcemap',
    );
  });

  // Runs the real npm pack: 1.3 s here, past 5 s on a busy CI runner.
  it('audits the maps a real npm pack would ship, read from the package folder', { timeout: 30_000 }, async () => {
    // Why: the source-mode scorecard must read the same map bytes npm would publish.
    const dir = mkdtempSync(path.join(tmpdir(), 'arki-pack-maps-'));
    try {
      mkdirSync(path.join(dir, 'dist'));
      mkdirSync(path.join(dir, 'src'));
      writeFileSync(path.join(dir, 'dist/index.js'), 'export {};\n//# sourceMappingURL=index.js.map\n');
      writeFileSync(path.join(dir, 'dist/index.js.map'), JSON.stringify({ version: 3, sources: ['../src/index.ts'], mappings: '' }));
      writeFileSync(path.join(dir, 'src/index.ts'), 'export {};\n');
      const manifest = { name: 'pkg', version: '1.0.0' };
      const withFiles = (files: readonly string[]) =>
        writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...manifest, files }));

      withFiles(['dist/**']);
      const without = await auditPack(dir, { manifest, isSourceDistributed: false });
      expect(without.ok && without.result.ruleHits.some(h => h.ruleId === 'map-sources-shipped')).toBe(true);

      withFiles(['dist/**', 'src/**']);
      const withSrc = await auditPack(dir, { manifest, isSourceDistributed: true });
      expect(withSrc.ok && withSrc.result.ruleHits.some(h => h.ruleId === 'map-sources-shipped')).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('DEFAULT_PACK_RULES contract', () => {
  it('exports a non-empty rule list', () => {
    expect(DEFAULT_PACK_RULES.length).toBeGreaterThan(0);
  });

  it('all rules have unique ids', () => {
    const ids = DEFAULT_PACK_RULES.map(r => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('isSourceDistributedManifest', () => {
  it('is true when files opts src in (src or src/**)', () => {
    expect(isSourceDistributedManifest({ files: ['dist/**', 'src/**'] })).toBe(true);
    expect(isSourceDistributedManifest({ files: ['dist', 'src'] })).toBe(true);
  });

  it('is false for dist-only, missing, or malformed files fields', () => {
    expect(isSourceDistributedManifest({ files: ['dist/**', 'README.md'] })).toBe(false);
    expect(isSourceDistributedManifest({})).toBe(false);
    expect(isSourceDistributedManifest({ files: 'src' })).toBe(false);
    // Negation patterns alone don't opt a package in.
    expect(isSourceDistributedManifest({ files: ['dist/**', '!src/**/*.test.*'] })).toBe(false);
  });
});
