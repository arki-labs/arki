import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { checkAll, checkLibrary, findingKey, updateBaseline } from './library-check';
import { leaves, readManifest } from './manifest';
import { plainThrowLines } from './plain-throws';

/** `group` is the parent folder (`fleet` for a fleet package); a random temp dir when omitted. */
function packageDir(folder: string, manifest: object, turbo: object | null, group = ''): string {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'arki-library-check-')), group, folder);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest));
  if (turbo) writeFileSync(path.join(dir, 'turbo.json'), JSON.stringify(turbo));
  // Fixtures model built packages: every declared `types` file exists (empty), so TYPES_W001 stays quiet.
  for (const target of Object.values(readManifest(dir).exports)) {
    for (const leaf of leaves(target)) {
      if (leaf.conditions.at(-1) !== 'types' && !leaf.value.endsWith('.d.ts')) continue;
      mkdirSync(path.dirname(path.join(dir, leaf.value)), { recursive: true });
      writeFileSync(path.join(dir, leaf.value), '');
    }
  }
  return dir;
}

// Private, so the agent-docs rules stay out of these tests; `docs.test.ts` covers them.
const good = {
  name: '@arki/demo',
  private: true,
  sideEffects: false,
  exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js', default: './dist/index.js' } },
};

describe('checkLibrary', () => {
  it('passes a well-formed package', () => {
    expect(checkLibrary(packageDir('demo', good, { tags: ['foundation'] }))).toEqual({ errors: [], warnings: [] });
  });

  it('fails a release when an export has no types, because consumers lose their typings', () => {
    const manifest = { ...good, exports: { '.': { import: './dist/index.js', default: './dist/index.js' } } };
    expect(checkLibrary(packageDir('demo', manifest, { tags: ['foundation'] })).errors).toEqual([
      'export "." has no "types"',
    ]);
  });

  it('fails when no Boundaries tag is set, because the layer rules would skip the package', () => {
    expect(checkLibrary(packageDir('demo', good, null)).errors).toHaveLength(1);
  });

  it('only warns about wildcard exports and sideEffects', () => {
    const manifest = { ...good, sideEffects: undefined, exports: { ...good.exports, './*': './dist/*.js' } };
    const result = checkLibrary(packageDir('demo', manifest, { tags: ['web'] }));
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(2);
  });

  it('does not ask a CSS export for types, because a stylesheet has no typings', () => {
    const manifest = {
      ...good,
      sideEffects: ['**/*.css'],
      exports: { ...good.exports, './styles.css': './src/styles.css', './theme.css': { default: './src/theme.css' } },
    };
    expect(checkLibrary(packageDir('demo', manifest, { tags: ['web'] }))).toEqual({ errors: [], warnings: [] });
  });

  it('still asks a code export without a "types" even when a CSS export sits next to it', () => {
    const manifest = { ...good, exports: { './x': { import: './dist/x.js' }, './a.css': './src/a.css' } };
    expect(checkLibrary(packageDir('demo', manifest, { tags: ['web'] })).errors).toEqual([
      'export "./x" has no "types"',
    ]);
  });

  it('accepts an exact sideEffects list but warns when it is missing', () => {
    const listed = { ...good, sideEffects: ['./dist/register.js'] };
    expect(checkLibrary(packageDir('demo', listed, { tags: ['web'] })).warnings).toEqual([]);
    const missing = { ...good, sideEffects: undefined };
    expect(checkLibrary(packageDir('demo', missing, { tags: ['web'] })).warnings).toHaveLength(1);
  });

  it('fails when the folder name differs from the package name, because the public mirror is named after the package', () => {
    expect(checkLibrary(packageDir('other', good, { tags: ['web'] })).errors).toEqual([
      'folder "other" should be "demo" (folder = name)',
    ]);
  });
});

// `packages/x` is `@arki/x`, `fleet/x` is `@fleet/x`; fleet packages are shared by our apps and never released.
describe('checkLibrary in fleet/', () => {
  const fleetGood = { ...good, name: '@fleet/demo' };
  const fleetTag = { tags: ['fleet'] };

  it('passes a private @fleet/* package', () => {
    expect(checkLibrary(packageDir('demo', fleetGood, fleetTag, 'fleet'))).toEqual({ errors: [], warnings: [] });
  });

  it('fails a fleet package that is not private, because release tooling must never publish it', () => {
    const manifest = { ...fleetGood, private: false };
    expect(checkLibrary(packageDir('demo', manifest, fleetTag, 'fleet')).errors).toContain(
      'a fleet package must be "private": true (fleet packages are never released)',
    );
  });

  it('fails a fleet package without a private flag, because absent means public', () => {
    const { private: _ignored, ...manifest } = fleetGood;
    expect(checkLibrary(packageDir('demo', manifest, fleetTag, 'fleet')).errors).toContain(
      'a fleet package must be "private": true (fleet packages are never released)',
    );
  });

  it('fails fleet/x named @arki/x, because the scope must match the folder', () => {
    expect(checkLibrary(packageDir('demo', good, fleetTag, 'fleet')).errors).toEqual([
      'name "@arki/demo" should start with "@fleet/" (scope = folder)',
    ]);
  });

  it('fails packages/x named @fleet/x, because packages/ holds only Arki libraries', () => {
    expect(checkLibrary(packageDir('demo', fleetGood, fleetTag, 'packages')).errors).toEqual([
      'name "@fleet/demo" should start with "@arki/" (scope = folder)',
    ]);
  });
});

describe('checkAll', () => {
  function repo(): string {
    const root = mkdtempSync(path.join(tmpdir(), 'arki-library-check-all-'));
    for (const [group, folder, manifest, turbo] of [
      ['packages', 'demo', good, { tags: ['web'] }],
      [
        'packages',
        'broken',
        { ...good, name: '@arki/broken', exports: { '.': { import: './dist/i.js' } } },
        { tags: ['web'] },
      ],
      ['tooling', 'cfg', { name: '@arki/cfg', exports: { '.': './x.js' } }, { tags: ['tooling'] }],
    ] as const) {
      const dir = path.join(root, group, folder);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest));
      writeFileSync(path.join(dir, 'turbo.json'), JSON.stringify(turbo));
    }
    return root;
  }

  it('walks fleet/ too, so a public fleet package fails the run', () => {
    const root = repo();
    const dir = path.join(root, 'fleet', 'shared');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...good, name: '@fleet/shared', private: false }));
    writeFileSync(path.join(dir, 'turbo.json'), JSON.stringify({ tags: ['fleet'] }));
    expect(checkAll(root, []).errors).toContainEqual({
      package: '@fleet/shared',
      error: 'a fleet package must be "private": true (fleet packages are never released)',
    });
  });

  it('walks packages and tooling and reports each error with its package', () => {
    const result = checkAll(repo(), []);
    expect(result.errors).toEqual([{ package: '@arki/broken', error: 'export "." has no "types"' }]);
  });

  it('lets a baselined error pass', () => {
    const entry = { package: '@arki/broken', error: 'export "." has no "types"', reason: 'being rebuilt' };
    const result = checkAll(repo(), [entry]);
    expect(result.errors).toEqual([]);
    expect(result.baselined).toBe(1);
    expect(result.stale).toEqual([]);
  });

  it('flags a baseline entry that no longer matches an error, so the file cannot rot', () => {
    const entry = { package: '@arki/demo', error: 'export "." has no "types"', reason: 'fixed long ago' };
    expect(checkAll(repo(), [entry]).stale).toEqual([entry]);
  });
});

describe('findingKey', () => {
  // Why: the exposed-type list follows dependency builds. Matching on it made
  // every baselined TYPES_E001 go stale and fail the run after a rebuild,
  // although no export changed.
  it('matches TYPES_E001 on the export, not on the list of exposed types', () => {
    expect(findingKey('TYPES_E001 export "." exposes Zod types: ZodPipe, ZodString')).toBe(
      findingKey('TYPES_E001 export "." exposes Zod types: ZodTemplateLiteral'),
    );
  });

  // Why: a new export that exposes Zod is a new finding and must fail.
  it('keeps two exports apart', () => {
    expect(findingKey('TYPES_E001 export "." exposes Zod types: ZodPipe')).not.toBe(
      findingKey('TYPES_E001 export "./core" exposes Zod types: ZodPipe'),
    );
  });

  // Why: other rules carry the finding's location after the colon, so it stays part of the match.
  it('matches other rules on the whole text', () => {
    const error = 'SRC_E001 string literal equals the package version: src/dot.ts line 113';
    expect(findingKey(error)).toBe(error);
  });
});

describe('updateBaseline', () => {
  it('drops stale entries, keeps known reasons and adds new errors with the given reason', () => {
    const kept = { package: '@arki/b', error: 'E1', reason: 'old reason' };
    const stale = { package: '@arki/a', error: 'E0', reason: 'fixed' };
    const entries = updateBaseline(
      [kept, stale],
      { errors: [{ package: '@arki/a', error: 'E2' }], stale: [stale] },
      'new',
    );
    expect(entries).toEqual([{ package: '@arki/a', error: 'E2', reason: 'new' }, kept]);
  });
});

function errorsFile(dir: string, source: string): void {
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  writeFileSync(path.join(dir, 'src', 'errors.ts'), source);
}

describe('error documentation enforcement', () => {
  const documented = `/** The post is missing.
    * @fix Create the post.
    * @verify bun run test
    */
    export const Missing = defineFailure('post.missing');`;

  it('requires summary and remediation for private libraries before release', () => {
    const dir = packageDir('demo', good, { tags: ['foundation'] });
    errorsFile(
      dir,
      `/** @fix Create it. \n * @verify bun run test \n */
      const Missing = defineFailure('post.missing');
      /** No remediation yet. */
      const Locked = defineFailure('post.locked');`,
    );
    expect(checkLibrary(dir).errors).toEqual([
      'ERR_E001 error code lacks summary, @fix or @verify in its JSDoc: post.locked (no @fix, @verify)',
      'ERR_E001 error code lacks summary, @fix or @verify in its JSDoc: post.missing (no summary)',
    ]);
  });

  it('fails the collector for conflicting originals across packages without repeating local duplicates', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'arki-error-collector-'));
    for (const folder of ['first', 'second']) {
      const dir = path.join(root, 'packages', folder);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...good, name: `@arki/${folder}` }));
      writeFileSync(path.join(dir, 'turbo.json'), JSON.stringify({ tags: ['foundation'] }));
      errorsFile(dir, documented);
      writeFileSync(path.join(dir, 'src', 'index.ts'), "export { Missing } from './errors';");
      writeFileSync(path.join(dir, 'src', 'alias.ts'), "export { Missing as Gone } from './errors';");
    }
    // A same-package collision already reported locally must not appear twice globally.
    writeFileSync(path.join(root, 'packages', 'first', 'src', 'other.ts'), documented);
    expect(checkAll(root, []).errors).toEqual([
      { package: '@arki/first', error: 'ERR_E002 error code has multiple definitions: post.missing' },
      { package: '@arki/second', error: 'ERR_E002 error code has multiple definitions: post.missing' },
    ]);
    // Re-exports alone retain a single original and cannot create a false collision.
    errorsFile(path.join(root, 'packages', 'second'), "export { Missing } from '@arki/first';");
    expect(checkAll(root, []).errors).toEqual([
      { package: '@arki/first', error: 'ERR_E002 error code has multiple definitions: post.missing' },
    ]);
  });
});

describe('ERR_E004 plain throws in shipped source', () => {
  // Why: agents fix errors by code; a built-in error class or a thrown string carries none.
  it.each([
    ['throw new Error', "throw new Error('no');"],
    ['throw new TypeError', "throw new TypeError('no');"],
    ['throw new RangeError', "throw new RangeError('no');"],
    ['throw new SyntaxError', "throw new SyntaxError('no');"],
    ['throw Error()', "throw Error('no');"],
    ['a parenthesized throw', "throw (new Error('no'));"],
    ['a thrown string', "throw 'no';"],
    ['a thrown template literal', 'throw `no`;'],
    ['a thrown template with a value', 'throw `no ${String(1)}`;'],
  ])('refuses %s', (_form, statement) => {
    expect(plainThrowLines(`export function f(): never {\n  ${statement}\n}\n`, 'src/a.ts')).toEqual([2]);
  });

  // Why: a coded subclass, a rethrow and an AggregateError of caught errors keep their codes.
  it('passes coded subclasses, rethrows, AggregateError, comments and strings', () => {
    const source = [
      '// throw new Error("in a line comment")',
      '/* throw new TypeError("in a block comment") */',
      '/** @example throw new Error(report.blockedReason); */',
      "const text = \"throw new Error('in a string')\";",
      'const template = `throw new Error(${text})`;',
      'export function f(error: unknown): never {',
      "  if (text === '') throw new QueueConfigError('coded');",
      "  if (text === 'a') throw new MoneyTypeError('coded');",
      "  if (text === 'b') throw new AggregateError([error], 'both failed');",
      '  throw error;',
      '}',
    ].join('\n');
    expect(plainThrowLines(source, 'src/a.ts')).toEqual([]);
  });

  it('reads TSX', () => {
    const source = "export const B = () => <button onClick={() => { throw new Error('x'); }} />;";
    expect(plainThrowLines(source, 'src/b.tsx')).toEqual([1]);
  });

  function withSource(files: Record<string, string>, manifest: object = good): string {
    const dir = packageDir('demo', manifest, { tags: ['foundation'] });
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    }
    return dir;
  }

  const plain = "export function f(): never {\n  throw new Error('no');\n}\nexport const g = () => {\n  throw 'no';\n};\n";

  it('reports each shipped file once, with the count and the lines', () => {
    expect(checkLibrary(withSource({ 'src/a.ts': plain })).errors).toEqual([
      'ERR_E004 plain throw in shipped source: src/a.ts: 2 (line 2, line 5)',
    ]);
  });

  // Why: tests and fixtures never ship, so their assertions may throw plain errors.
  it('skips tests, type tests, specs, fixtures and test folders', () => {
    const dir = withSource({
      'src/a.test.ts': plain,
      'src/a.spec.tsx': plain,
      'src/a.test-d.ts': plain,
      'src/a.fixture.ts': plain,
      'src/__tests__/a.ts': plain,
      'src/tests/a.ts': plain,
      'src/fixtures/a.ts': plain,
      'scripts/a.ts': plain,
    });
    expect(checkLibrary(dir).errors).toEqual([]);
  });

  // Why: only what npm packs reaches users; `files` decides that.
  it('skips a src file that package.json "files" leaves out', () => {
    const manifest = { ...good, files: ['dist/**', 'src/**', '!src/test-support.ts'] };
    const dir = withSource({ 'src/test-support.ts': plain, 'src/a.ts': plain }, manifest);
    expect(checkLibrary(dir).errors).toEqual(['ERR_E004 plain throw in shipped source: src/a.ts: 2 (line 2, line 5)']);
  });

  function repoWith(source: string): string {
    const root = mkdtempSync(path.join(tmpdir(), 'arki-plain-throws-'));
    const dir = path.join(root, 'packages', 'demo');
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify(good));
    writeFileSync(path.join(dir, 'turbo.json'), JSON.stringify({ tags: ['foundation'] }));
    writeFileSync(path.join(dir, 'src', 'a.ts'), source);
    return root;
  }

  const entry = { package: '@arki/demo', error: 'ERR_E004 plain throw in shipped source: src/a.ts: 2', reason: 'known' };

  // Why: an edit above a baselined throw moves its line; that must not fail the run.
  it('keeps a baseline entry when the throws move', () => {
    const result = checkAll(repoWith(`// a new first line\n${plain}`), [entry]);
    expect(result.errors).toEqual([]);
    expect(result.stale).toEqual([]);
  });

  // Why: the baseline only shrinks; a converted throw changes the count and leaves the entry stale.
  it('fails a stale baseline entry once a throw is converted', () => {
    const result = checkAll(repoWith("export function f(): never {\n  throw new Error('no');\n}\n"), [entry]);
    expect(result.stale).toEqual([entry]);
    expect(result.errors).toEqual([
      { package: '@arki/demo', error: 'ERR_E004 plain throw in shipped source: src/a.ts: 1 (line 2)' },
    ]);
  });

  it('fails a new throw in a baselined file', () => {
    const result = checkAll(repoWith(`${plain}export const h = () => {\n  throw new RangeError('no');\n};\n`), [entry]);
    expect(result.errors).toHaveLength(1);
    expect(result.stale).toEqual([entry]);
  });
});
