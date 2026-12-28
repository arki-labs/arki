import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { checkExamples, compileExamples, docFiles, extractExamples, extractRegion, runExamples, stitch } from './doc-examples';
import { readManifest } from './manifest';

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'doc-package');
const ZOD = path.dirname(createRequire(import.meta.url).resolve('zod/package.json'));

/**
 * A copy of the fixture next to a `node_modules` that links it by name (so
 * examples resolve `@arki/doc-package` through `exports`, like the workspace)
 * and links `zod` (so an undeclared import resolves, like a hoisted root).
 */
function fixture(readme?: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'arki-doc-examples-'));
  const dir = path.join(root, 'doc-package');
  cpSync(FIXTURE, dir, { recursive: true });
  mkdirSync(path.join(root, 'node_modules', '@arki'), { recursive: true });
  symlinkSync(dir, path.join(root, 'node_modules', '@arki', 'doc-package'));
  symlinkSync(ZOD, path.join(root, 'node_modules', 'zod'));
  if (readme !== undefined) writeFileSync(path.join(dir, 'README.md'), readme);
  return dir;
}

const fence = (info: string, ...body: string[]): string => ['```' + info, ...body, '```'].join('\n');

/** The `--json` report, as a consumer reads it. */
const reportSchema = z.object({
  examples: z.number(),
  modules: z.number(),
  ran: z.number(),
  skipped: z.number(),
  failures: z.array(z.object({ rule: z.string(), file: z.string(), line: z.number(), message: z.string() })),
});

describe('extractExamples', () => {
  it('reads the four fence forms and ignores non-code languages', () => {
    const markdown = [
      fence('ts', 'a();'),
      fence('ts run', 'b();'),
      fence('ts continue', 'c();'),
      fence('ts skip="needs Stripe keys"', 'd();'),
      fence('sh', 'bun run test:docs'),
      fence('json', '{}'),
    ].join('\n\n');
    const { examples, failures } = extractExamples('README.md', markdown);
    expect(failures).toEqual([]);
    expect(examples.map(({ line, run, continues, skip }) => ({ line, run, continues, skip }))).toEqual([
      { line: 1, run: false, continues: false, skip: undefined },
      { line: 5, run: true, continues: false, skip: undefined },
      { line: 9, run: false, continues: true, skip: undefined },
      { line: 13, run: false, continues: false, skip: 'needs Stripe keys' },
    ]);
  });

  it('normalises language aliases, so `typescript` blocks are checked like `ts`', () => {
    const { examples } = extractExamples(
      'README.md',
      [fence('typescript', 'a();'), fence('javascript', 'b();')].join('\n'),
    );
    expect(examples.map(example => example.lang)).toEqual(['ts', 'js']);
  });

  it('reads tilde fences, fences inside list items (indent stripped) and CRLF files', () => {
    const markdown = ['1. Step one:', '', '   ~~~ts', '   const a = 1;', '   ~~~', ''].join('\r\n');
    const { examples } = extractExamples('README.md', markdown);
    expect(examples).toHaveLength(1);
    expect(examples[0]?.code).toBe('const a = 1;');
    expect(examples[0]?.line).toBe(3);
  });

  it('treats a fence inside a longer outer fence as text, so Markdown shown in Markdown is not an example', () => {
    const markdown = ['````md', '```ts', 'not(an, example);', '```', '````'].join('\n');
    expect(extractExamples('README.md', markdown)).toEqual({ examples: [], failures: [] });
  });

  it('fails a skip without a quoted reason, because a silent skip hides drift', () => {
    for (const info of ['ts skip', 'ts skip=""', 'ts skip=later']) {
      expect(extractExamples('README.md', fence(info, 'a();')).failures.map(item => item.rule)).toEqual(['DOCX_E003']);
    }
  });

  it('fails an unknown word and an unclosed fence at the opening line', () => {
    expect(extractExamples('README.md', fence('ts title="x"', 'a();')).failures).toMatchObject([
      { rule: 'DOCX_E005', line: 1 },
    ]);
    expect(extractExamples('README.md', 'text\n```ts\na();\n').failures).toMatchObject([
      { rule: 'DOCX_E005', line: 2, message: expect.stringContaining('unclosed') },
    ]);
  });

  it('fails a continue with nothing before it in the same file', () => {
    expect(extractExamples('docs/agent-guide.md', fence('ts continue', 'a();')).failures).toMatchObject([
      { rule: 'DOCX_E004', file: 'docs/agent-guide.md', line: 1 },
    ]);
  });

  it('skips a continue after a skipped block with the same reason, so the chain never compiles half-way', () => {
    const { examples } = extractExamples(
      'README.md',
      [fence('ts skip="needs Postgres"', 'a();'), fence('ts continue', 'b();')].join('\n'),
    );
    expect(examples.map(example => example.skip)).toEqual(['needs Postgres', 'needs Postgres']);
  });
});

describe('stitch', () => {
  it('appends continue blocks to the module before them and keeps run from the first block', () => {
    const { examples } = extractExamples(
      'README.md',
      [fence('ts run', 'const a = 1;'), fence('tsx continue', 'const b = <div />;'), fence('js', 'c();')].join('\n'),
    );
    const modules = stitch(examples);
    expect(modules.map(({ code, lang, run }) => ({ code, lang, run }))).toEqual([
      { code: 'const a = 1;\nconst b = <div />;', lang: 'tsx', run: true },
      { code: 'c();', lang: 'js', run: false },
    ]);
  });
});

describe('checkExamples on the fixture', () => {
  it('reports one failure per rule at the README line, and passes the good blocks', () => {
    const report = checkExamples(fixture(), { run: true });
    expect(report.failures.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`)).toEqual([
      'DOCX_E004 README.md:5',
      'DOCX_E001 README.md:21',
      'DOCX_E002 README.md:26',
      'DOCX_E003 README.md:32',
      'DOCX_E005 README.md:38',
      'DOCX_E006 README.md:45',
      'DOCX_E007 README.md:52',
    ]);
    // The guide's `run` chain asserts its outcome and passes; the README's throwing block fails.
    expect(report.ran).toBe(2);
    expect(reportSchema.parse(report).modules).toBe(6);
  });

  it('accepts a correct block that imports the package and a subpath by name', () => {
    const readme = fence(
      'ts run',
      "import { greet } from '@arki/doc-package';",
      "import { connect } from '@arki/doc-package/pg';",
      "if (greet(connect('pg://x').url) !== 'Hello, pg://x') throw new Error('wrong greeting');",
    );
    expect(checkExamples(fixture(readme), { run: true }).failures).toEqual([]);
  });

  it('checks only the files named in `only`', () => {
    // Why: --file lets an author iterate on one guide in seconds; a filter that
    // leaked other files' failures (or dropped the named one) would mislead them.
    const dir = fixture(fence('ts', "import { greet } from '@arki/doc-package';", '// @ts-expect-error', 'greet(1);'));
    mkdirSync(path.join(dir, 'docs'), { recursive: true });
    writeFileSync(path.join(dir, 'docs', 'guide.md'), fence('ts', "import { greet } from '@arki/doc-package';", "greet('a');"));
    const guide = checkExamples(dir, { run: false, only: ['docs/guide.md'] });
    expect(guide).toMatchObject({ examples: 1, failures: [] });
    expect(checkExamples(dir, { run: false, only: ['README.md'] }).failures.map(item => item.rule)).toEqual(['DOCX_E006']);
  });

  it('bans @ts-expect-error, because any error satisfies it and the block proves nothing', () => {
    const readme = fence('ts', "import { greet } from '@arki/doc-package';", '// @ts-expect-error', 'greet(1);');
    expect(checkExamples(fixture(readme), { run: false }).failures).toMatchObject([
      { rule: 'DOCX_E006', line: 3, message: expect.stringContaining('@ts-expect-error') },
    ]);
  });

  it('bans as unknown as, because it hides a wrong type', () => {
    const readme = fence('ts', 'export const n = "1" as unknown as number;');
    expect(checkExamples(fixture(readme), { run: false }).failures.map(item => item.rule)).toEqual(['DOCX_E006']);
  });

  it('fails a relative import, because the reader has no ./app', () => {
    const readme =
      fence('ts skip="needs the app"', 'x();') + '\n' + fence('ts', "import { app } from './app';", 'app;');
    const rules = checkExamples(fixture(readme), { run: false }).failures.map(item => item.rule);
    expect(rules).toContain('DOCX_E007');
  });

  it('counts skips and runs nothing with --no-run', () => {
    const readme = [
      fence('ts skip="needs Stripe keys"', 'pay();'),
      fence('ts run', "throw new Error('never runs');"),
    ].join('\n');
    const report = checkExamples(fixture(readme), { run: false });
    // Two README blocks plus the guide's two-block chain.
    expect(report).toMatchObject({ examples: 4, skipped: 1, ran: 0, failures: [] });
  });

  it('fails once with E008 when the build output is missing, naming build', () => {
    const dir = fixture();
    rmSync(path.join(dir, 'dist'), { recursive: true });
    const failures = checkExamples(dir, { run: true }).failures.filter(item => item.rule === 'DOCX_E008');
    expect(failures).toHaveLength(1);
    expect(failures[0]?.message).toContain('build');
  });

  it('passes a package with no examples', () => {
    const dir = fixture('# Nothing to run\n');
    rmSync(path.join(dir, 'docs'), { recursive: true });
    expect(checkExamples(dir, { run: true })).toMatchObject({ examples: 0, modules: 0, failures: [] });
  });

  it('writes only under .cache/doc-examples, with a header naming the source line', () => {
    const dir = fixture(fence('ts', 'export const a = 1;'));
    checkExamples(dir, { run: false });
    expect(readFileSync(path.join(dir, '.cache/doc-examples/readme-1.ts'), 'utf8')).toBe(
      '// from README.md:1\nexport const a = 1;\nexport {};\n',
    );
  });
});

describe('runExamples', () => {
  it('fails a run block that hangs, after the timeout', () => {
    const dir = fixture(fence('ts run', 'for (;;) {}'));
    const manifest = readManifest(dir);
    const modules = stitch(extractExamples('README.md', readFileSync(path.join(dir, 'README.md'), 'utf8')).examples);
    expect(compileExamples(dir, manifest, modules)).toEqual([]);
    expect(runExamples(dir, modules, { timeoutMs: 1500 })).toMatchObject([
      { rule: 'DOCX_E002', message: expect.stringContaining('timed out') },
    ]);
  });

  it('fails only run modules, naming bun, when bun is missing', () => {
    const dir = fixture(fence('ts run', 'export const a = 1;'));
    const modules = stitch(extractExamples('README.md', readFileSync(path.join(dir, 'README.md'), 'utf8')).examples);
    compileExamples(dir, readManifest(dir), modules);
    expect(runExamples(dir, modules, { env: { PATH: '/nonexistent' } })).toMatchObject([
      { rule: 'DOCX_E002', message: expect.stringContaining('bun') },
    ]);
  });
});

/** The fixture has no Node types, so a printing example declares `console` itself. */
const LOG = 'declare const console: { log(text: string): void };';

const REGION_SOURCE = [
  'import { greet } from "@arki/doc-package";',
  '// #region hello',
  'export function hello() {',
  '  return greet("a");',
  '}',
  '// #endregion',
  '',
].join('\n');

/** A fixture whose README is `readme` and which ships `examples/x.ts`. */
function withExample(readme: string, source = REGION_SOURCE): string {
  const dir = fixture(readme);
  mkdirSync(path.join(dir, 'examples'));
  writeFileSync(path.join(dir, 'examples', 'x.ts'), source);
  return dir;
}

describe('docFiles', () => {
  it('scans nested docs the package ships and ignores the rest, so a docs/ page cannot hide a broken example', () => {
    // Why: only shipped Markdown reaches readers; nested guides need the same proof as the README.
    const dir = fixture();
    mkdirSync(path.join(dir, 'docs', 'guides'), { recursive: true });
    writeFileSync(path.join(dir, 'docs', 'guides', 'deep.md'), '# Deep\n');
    writeFileSync(path.join(dir, 'notes.md'), '# Not shipped\n');
    expect(docFiles(dir, readManifest(dir))).toEqual(['README.md', 'docs/agent-guide.md', 'docs/guides/deep.md']);
  });

  it('reports a broken example in a nested docs page at its own file and line', () => {
    // Why: the release gate names the page to fix.
    const dir = fixture(fence('ts', 'export const ok = 1;'));
    mkdirSync(path.join(dir, 'docs', 'guides'), { recursive: true });
    writeFileSync(path.join(dir, 'docs', 'guides', 'deep.md'), '# Deep\n\n' + fence('ts', 'export const n: number = "x";'));
    const failures = checkExamples(dir, { run: false }).failures.filter(item => item.file === 'docs/guides/deep.md');
    expect(failures).toMatchObject([{ rule: 'DOCX_E001', line: 4 }]);
  });
});

describe('ts run expect', () => {
  it('passes when stdout equals the next text block, trimmed', () => {
    // Why: a README that shows output must show what the code really prints.
    const readme = [fence('ts run expect', LOG, 'console.log("hi");'), fence('text', 'hi')].join('\n\n');
    expect(checkExamples(fixture(readme), { run: true }).failures).toEqual([]);
  });

  it('fails with both outputs when they differ, at the text block', () => {
    // Why: stale output is the most common doc drift; the message must show the gap.
    const readme = [fence('ts run expect', LOG, 'console.log("hi");'), fence('text', 'bye')].join('\n\n');
    const failures = checkExamples(fixture(readme), { run: true }).failures;
    expect(failures).toMatchObject([
      { rule: 'DOCX_E010', line: 6, message: expect.stringMatching(/expected:\nbye\nprinted:\nhi/) },
    ]);
  });

  it('fails when no text block follows, so expect cannot be silently dropped', () => {
    // Why: an expect with nothing to compare would pass for the wrong reason.
    const readme = [fence('ts run expect', LOG, 'console.log("hi");'), fence('sh', 'echo hi')].join('\n\n');
    expect(checkExamples(fixture(readme), { run: true }).failures.map(item => item.rule)).toEqual(['DOCX_E009']);
  });

  it('rejects expect without run and expect on a continue block', () => {
    // Why: output can only be compared for code that runs, and a chain has one output.
    const lone = extractExamples('README.md', fence('ts expect', 'a();')).failures;
    const chained = extractExamples('README.md', [fence('ts run', 'a();'), fence('ts continue expect', 'b();')].join('\n')).failures;
    expect([...lone, ...chained].map(item => item.rule)).toEqual(['DOCX_E005', 'DOCX_E005']);
  });

  it('does not compare when --no-run, because nothing printed', () => {
    // Why: --no-run is the fast typecheck-only mode.
    const readme = [fence('ts run expect', LOG, 'console.log("hi");'), fence('text', 'bye')].join('\n\n');
    expect(checkExamples(fixture(readme), { run: false }).failures).toEqual([]);
  });
});

describe('extractRegion', () => {
  it('returns the lines between the markers, dedented', () => {
    // Why: docs show the snippet as written for a reader, not with the file's nesting.
    const source = ['function f() {', '  // #region body', '  const a = 1;', '    const b = 2;', '  // #endregion', '}'].join('\n');
    expect(extractRegion(source, 'body')).toBe('const a = 1;\n  const b = 2;');
  });

  it('keeps a nested region inside the outer one and returns undefined for a missing or unclosed region', () => {
    // Why: a wrong region must fail loudly, not publish a truncated snippet.
    const nested = ['// #region a', 'x;', '// #region b', 'y;', '// #endregion', 'z;', '// #endregion'].join('\n');
    expect(extractRegion(nested, 'a')).toBe('x;\n// #region b\ny;\n// #endregion\nz;');
    expect(extractRegion(nested, 'missing')).toBeUndefined();
    expect(extractRegion('// #region open\nx;', 'open')).toBeUndefined();
  });
});

describe('ts from=', () => {
  const body = 'export function hello() {\n  return greet("a");\n}';

  it('passes when the block equals the region and is not compiled itself', () => {
    // Why: the snippet comes from tested source, so the doc cannot drift from it.
    const dir = withExample(fence('ts from="examples/x.ts#hello"', ...body.split('\n')));
    const report = checkExamples(dir, { snippets: 'warning', run: true });
    expect(report).toMatchObject({ examples: 3, failures: [] });
    expect(existsSync(path.join(dir, '.cache/doc-examples/readme-1.ts'))).toBe(false);
  });

  it('fails a stale block, and --write refreshes it in place', () => {
    // Why: one command repairs drift; a plain run only reports it.
    const dir = withExample(['Intro', '', fence('ts from="examples/x.ts#hello"', 'old();'), '', 'Outro'].join('\n'));
    expect(checkExamples(dir, { snippets: 'warning', run: false }).failures).toMatchObject([{ rule: 'DOCX_E011', line: 3 }]);
    expect(checkExamples(dir, { snippets: 'warning', run: false, write: true }).failures).toEqual([]);
    expect(readFileSync(path.join(dir, 'README.md'), 'utf8')).toBe(
      ['Intro', '', fence('ts from="examples/x.ts#hello"', ...body.split('\n')), '', 'Outro'].join('\n'),
    );
    expect(checkExamples(dir, { snippets: 'warning', run: false }).failures).toEqual([]);
  });

  it('keeps the indent of a fence inside a list item when it refreshes', () => {
    // Why: rewriting must not break the list the block sits in.
    const dir = withExample('1. Step\n\n   ```ts from="examples/x.ts#hello"\n   old();\n   ```\n');
    checkExamples(dir, { run: false, write: true });
    expect(readFileSync(path.join(dir, 'README.md'), 'utf8')).toBe(
      '1. Step\n\n   ```ts from="examples/x.ts#hello"\n   export function hello() {\n     return greet("a");\n   }\n   ```\n',
    );
  });

  it('fails a missing file, a missing region and a path outside the package, even with --write', () => {
    // Why: --write must never invent content or read files outside the package.
    const readme = [
      fence('ts from="examples/none.ts#hello"', 'a();'),
      fence('ts from="examples/x.ts#nope"', 'a();'),
      fence('ts from="../outside.ts#hello"', 'a();'),
    ].join('\n');
    const failures = checkExamples(withExample(readme), { run: false, write: true }).failures;
    expect(failures.map(item => item.rule)).toEqual(['DOCX_E012', 'DOCX_E012', 'DOCX_E012']);
  });

  it('rejects a malformed from and from combined with run', () => {
    // Why: a from block is a mirror; a half-written word must fail, not pass as plain code.
    const rules = ['ts from="x.ts"', 'ts from=x.ts#a', 'ts run from="x.ts#a"'].flatMap(info =>
      extractExamples('README.md', fence(info, 'a();')).failures.map(item => item.rule),
    );
    expect(rules).toEqual(['DOCX_E005', 'DOCX_E005', 'DOCX_E005']);
  });
});

describe('report summary', () => {
  it('lists skipped blocks with file, line and reason, and counts compiled and run modules', () => {
    // Why: the release tooling shows what a package chose not to prove.
    const readme = [fence('ts skip="needs Stripe keys"', 'pay();'), fence('ts run', 'export const a = 1;')].join('\n');
    const report = checkExamples(fixture(readme), { run: true });
    expect(report).toMatchObject({
      skipped: 1,
      skippedBlocks: [{ file: 'README.md', line: 1, reason: 'needs Stripe keys' }],
      compiled: 2,
      ran: 2,
    });
  });
});

const FIXTURE_SOURCE = ['export const answer: number = 42;', 'export const double = (value: number): number => value * 2;', ''].join('\n');
const FIXTURE_LINK = 'Blocks import the [docs fixture](docs/examples/fixture.ts).';

/** A fixture package whose README is `readme` and whose docs fixture is `source`. */
function withDocsFixture(readme: string, source = FIXTURE_SOURCE): string {
  const dir = fixture(readme);
  mkdirSync(path.join(dir, 'docs', 'examples'), { recursive: true });
  writeFileSync(path.join(dir, 'docs', 'examples', 'fixture.ts'), source);
  return dir;
}

describe('the docs fixture (./fixture.ts)', () => {
  it('runs an app-shaped block against the fixture, checked by its output', () => {
    // Why: blocks that need an app's tables or services must run for real, not hide behind skip=.
    const block = fence('ts run expect', "import { answer, double } from './fixture.ts';", LOG, 'console.log(String(double(answer)));');
    const report = checkExamples(withDocsFixture([FIXTURE_LINK, block, fence('text', '84')].join('\n\n')), { run: true, only: ['README.md'] });
    expect(report.failures).toEqual([]);
    expect(report.ran).toBe(1);
  });

  it('carries the fixture through a continue chain', () => {
    // Why: tutorials import the fixture once, in the first step, and later steps use it.
    const readme = [
      FIXTURE_LINK,
      fence('ts run expect', "import { answer } from './fixture.ts';", LOG, 'const total = answer + 1;'),
      fence('text', '43'),
      fence('ts continue', 'console.log(String(total));'),
    ].join('\n\n');
    expect(checkExamples(withDocsFixture(readme), { run: true }).failures).toEqual([]);
  });

  it('fails a page that imports the fixture without linking it', () => {
    // Why: an import of a file the reader cannot find is a hidden prelude; the page must point to it.
    const block = fence('ts', "import { answer } from './fixture.ts';", 'const n: number = answer;');
    const failures = checkExamples(withDocsFixture(block), { run: false }).failures;
    expect(failures.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`)).toEqual(['DOCX_E014 README.md:1']);
  });

  it('accepts a reference-style link, and resolves links relative to the page', () => {
    // Why: docs/agent-guide.md links the same file as `examples/fixture.ts`; both forms are a real link.
    const readme = [fence('ts', "import { answer } from './fixture.ts';", 'const n: number = answer;'), '[fixture]: ./docs/examples/fixture.ts'].join('\n\n');
    const dir = withDocsFixture(readme);
    writeFileSync(
      path.join(dir, 'docs', 'agent-guide.md'),
      ['See [the fixture](examples/fixture.ts#L1).', fence('ts', "import { double } from './fixture.ts';", 'const n: number = double(1);')].join('\n\n'),
    );
    expect(checkExamples(dir, { run: false }).failures).toEqual([]);
  });

  it('fails an import of the fixture when the package has none', () => {
    // Why: TS2307 alone would not say where the fixture belongs; DOCX_E013 names docs/examples/fixture.ts.
    const readme = [FIXTURE_LINK, fence('ts', "import { answer } from './fixture.ts';")].join('\n\n');
    expect(checkExamples(fixture(readme), { run: false }).failures.map(item => item.rule)).toContain('DOCX_E013');
  });

  it('holds the fixture to the block bans and reports its type errors at its own lines', () => {
    // Why: readers copy the fixture too, and a broken fixture must not look like a broken block.
    const source = ['export const answer: number = 42;', 'export const loose = (value: any) => value;', 'export const wrong: string = 1;', ''].join('\n');
    const readme = [FIXTURE_LINK, fence('ts', "import { answer } from './fixture.ts';")].join('\n\n');
    const failures = checkExamples(withDocsFixture(readme, source), { run: false }).failures;
    expect(failures.map(({ rule, file, line }) => `${rule} ${file}:${String(line)}`)).toEqual([
      'DOCX_E006 docs/examples/fixture.ts:2',
      'DOCX_E001 docs/examples/fixture.ts:3',
    ]);
  });

  it('still rejects every other relative import', () => {
    // Why: only the named fixture is allowed; `./schema` would be a file no reader has.
    const readme = [FIXTURE_LINK, fence('ts', "import { schema } from './schema.ts';")].join('\n\n');
    expect(checkExamples(withDocsFixture(readme), { run: false }).failures.map(item => item.rule)).toContain('DOCX_E007');
  });
});

describe('ts from= snippets stand alone (DOCX_E015)', () => {
  const shown = 'export function hello() {\n  return greet("a");\n}';
  const readme = fence('ts from="examples/x.ts#hello"', ...shown.split('\n'));

  it('fails a region that uses a name imported above the region start', () => {
    // Why: a reader copies only the shown lines, so a missing import breaks their code.
    const dir = withExample(readme);
    const report = checkExamples(dir, { run: false, snippets: 'error' });
    expect(report.failures).toMatchObject([
      {
        rule: 'DOCX_E015',
        file: 'README.md',
        line: 1,
        message: expect.stringContaining('uses greet but does not import it; move the region start above the imports'),
      },
    ]);
  });

  it('only warns while the severity is warning, and keeps the run green', () => {
    const report = checkExamples(withExample(readme), { snippets: 'warning', run: false });
    expect(report.failures).toEqual([]);
    expect(report.warnings).toMatchObject([{ rule: 'DOCX_E015', line: 1 }]);
  });

  it('passes a region that starts above its imports', () => {
    const source = REGION_SOURCE.replace('// #region hello\n', '').replace(/^/, '// #region hello\n');
    const dir = withExample(
      fence('ts from="examples/x.ts#hello"', 'import { greet } from "@arki/doc-package";', ...shown.split('\n')),
      source,
    );
    const report = checkExamples(dir, { run: false, snippets: 'error' });
    expect(report.failures).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it('leaves a ts continue block alone', () => {
    const dir = withExample(
      [
        fence('ts', 'import { greet } from "@arki/doc-package";', 'const a = greet("a");'),
        fence('ts continue', 'const b = greet(a);'),
        fence('ts from="examples/x.ts#hello"', 'import { greet } from "@arki/doc-package";', ...shown.split('\n')),
      ].join('\n\n'),
      REGION_SOURCE.replace('import { greet } from "@arki/doc-package";\n// #region hello\n', '// #region hello\nimport { greet } from "@arki/doc-package";\n'),
    );
    const report = checkExamples(dir, { run: false, snippets: 'error' });
    expect(report.failures).toEqual([]);
  });
});
