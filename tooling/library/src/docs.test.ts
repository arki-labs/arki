import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { checkDocs, checkSource, headingAnchors, isShipped, localLinks, parseLlmsTxt } from './docs';
import { checkAll, checkLibrary } from './library-check';
import { readManifest } from './manifest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, '..', 'fixtures', 'doc-package');
const REPO = path.join(HERE, '..', '..', '..');

/** A copy of the well-formed fixture; `edit` rewrites files in it before the check. */
function docPackage(edit: Record<string, string | null> = {}, manifest: object = {}): string {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'arki-docs-')), 'doc-package');
  cpSync(FIXTURE, dir, { recursive: true });
  for (const [file, body] of Object.entries(edit)) {
    if (body === null) rmSync(path.join(dir, file));
    else writeFileSync(path.join(dir, file), body);
  }
  const current: object = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...current, ...manifest }));
  return dir;
}

function errorsOf(dir: string): string[] {
  return checkDocs(dir, readManifest(dir)).errors;
}

const llms = readFileSync(path.join(FIXTURE, 'llms.txt'), 'utf8');
const guide = readFileSync(path.join(FIXTURE, 'docs/agent-guide.md'), 'utf8');

describe('checkDocs', () => {
  it('passes the well-formed fixture', () => {
    expect(checkDocs(docPackage(), readManifest(docPackage()))).toEqual({ errors: [], warnings: [] });
  });

  it('names each missing file once, so a package with no docs is three baseline lines', () => {
    const dir = docPackage({ 'README.md': null, 'llms.txt': null, 'docs/agent-guide.md': null }, { scripts: {} });
    expect(errorsOf(dir)).toEqual([
      'DOC_E001 no README.md',
      'DOC_E002 no llms.txt',
      'DOC_E003 no docs/agent-guide.md',
      'DOC_E013 no "test:docs" script: add "test:docs": "arki-doc-examples"',
    ]);
  });

  it('fails a title that is not the package name, because agents match the H1 to the import', () => {
    expect(errorsOf(docPackage({ 'llms.txt': llms.replace('# @arki/doc-package', '# Doc package') }))).toEqual([
      'DOC_E004 llms.txt must start with "# @arki/<name>" then one "> " summary line: line 1 is not "# @arki/doc-package"',
    ]);
  });

  it('fails a missing summary line', () => {
    expect(errorsOf(docPackage({ 'llms.txt': llms.replace('> A fixture', 'A fixture') }))[0]).toMatch(
      /^DOC_E004 .*no "> " line/,
    );
  });

  it('fails misordered or extra sections and allows a trailing Optional', () => {
    const swapped = llms
      .replace('## Start here', '## TEMP')
      .replace('## By task', '## Start here')
      .replace('## TEMP', '## By task');
    expect(errorsOf(docPackage({ 'llms.txt': swapped }))[0]).toMatch(/^DOC_E005 /);
    expect(errorsOf(docPackage({ 'llms.txt': `${llms}\n## Files\n- src\n` }))[0]).toMatch(/^DOC_E005 .*Files/);
    expect(errorsOf(docPackage({ 'llms.txt': `${llms}\n## Optional\n- [README](README.md)\n` }))).toEqual([]);
  });

  it('lists missing and extra import paths, because they are the drift agents copy', () => {
    const edited = llms.replace('- `@arki/doc-package/pg`: `connect(url)`.', '- `@arki/doc-package/x`: nothing.');
    expect(errorsOf(docPackage({ 'llms.txt': edited }))).toEqual([
      'DOC_E006 llms.txt "Import paths" differs from exports: missing ./pg; extra ./x',
    ]);
  });

  it('accepts several specifiers on one bullet, so a package with 70 subpaths fits', () => {
    const grouped = llms.replace(
      '- `@arki/doc-package`: `greet(name)`.\n- `@arki/doc-package/pg`: `connect(url)`.',
      '- Entries: `@arki/doc-package`, `@arki/doc-package/pg`',
    );
    expect(errorsOf(docPackage({ 'llms.txt': grouped }))).toEqual([]);
  });

  it('fails above 80 lines or 8 KiB and warns above 60 lines, because agents read the file whole', () => {
    const padded = (lines: number): string => `${llms}${'\n'.repeat(lines - llms.split('\n').length + 1)}`;
    expect(errorsOf(docPackage({ 'llms.txt': padded(81) }))[0]).toMatch(/^DOC_E007 .*81 lines/);
    const warned = checkDocs(docPackage({ 'llms.txt': padded(61) }), readManifest(FIXTURE));
    expect(warned.errors).toEqual([]);
    expect(warned.warnings).toEqual(['DOC_W002 llms.txt over 60 lines: 61 lines']);
    const heavy = llms.replace('## Rules that bite\n', `## Rules that bite\n- ${'x'.repeat(8193 - llms.length)}\n`);
    expect(errorsOf(docPackage({ 'llms.txt': heavy }))[0]).toMatch(/^DOC_E007 .*bytes/);
  });

  it('fails a broken file link and a broken anchor, and resolves a numbered heading anchor', () => {
    const broken = llms
      .replace('(docs/agent-guide.md#greet-someone)', '(docs/agent-guide.md#nowhere)')
      .replace('(README.md)', '(docs/missing.md)');
    expect(errorsOf(docPackage({ 'llms.txt': broken }))).toEqual([
      'DOC_E008 broken local link or anchor: llms.txt links docs/missing.md',
      'DOC_E008 broken local link or anchor: llms.txt links docs/agent-guide.md#nowhere',
    ]);
    const numbered = guide.replace('## Verify', '## Verify\n\n## 4. The verification loop');
    const linked = llms.replace('(docs/agent-guide.md#greet-someone)', '(docs/agent-guide.md#4-the-verification-loop)');
    expect(errorsOf(docPackage({ 'llms.txt': linked, 'docs/agent-guide.md': numbered }))).toEqual([]);
  });

  it('fails a link that leaves the package, because it is dead in the tarball', () => {
    const outside = guide.replace('[llms.txt](../llms.txt)', '[app](../../apps/x/README.md)');
    expect(errorsOf(docPackage({ 'docs/agent-guide.md': outside }))).toEqual([
      'DOC_E009 link leaves the package: docs/agent-guide.md links ../../apps/x/README.md',
    ]);
  });

  it('fails a missing guide section but allows extra H2s between them', () => {
    // The llms.txt link to #verify breaks with it.
    expect(errorsOf(docPackage({ 'docs/agent-guide.md': guide.replace('## Verify', '## Checks') }))).toEqual([
      'DOC_E008 broken local link or anchor: llms.txt links docs/agent-guide.md#verify',
      'DOC_E010 agent guide missing or misordered section: missing Verify',
    ]);
    expect(
      errorsOf(docPackage({ 'docs/agent-guide.md': guide.replace('## Errors', '## Setup\n\nx\n\n## Errors') })),
    ).toEqual([]);
  });

  it('asks a package with a ./dot export to verify with dot explain and dot doctor', () => {
    const exports = {
      '.': { types: './dist/index.d.ts', import: './dist/index.js' },
      './pg': { types: './dist/pg.d.ts', import: './dist/pg.js' },
      './dot': { types: './dist/index.d.ts', import: './dist/index.js' },
    };
    const withDot = llms.replace('## Start here', '- `@arki/doc-package/dot`: the adapter.\n\n## Start here');
    const readmeWithDot = readFileSync(path.join(FIXTURE, 'README.md'), 'utf8').replace('`@arki/doc-package` and `@arki/doc-package/pg`.', '`@arki/doc-package`, `@arki/doc-package/pg` and `@arki/doc-package/dot`.');
    expect(errorsOf(docPackage({ 'llms.txt': withDot, 'README.md': readmeWithDot }, { exports }))).toEqual([
      'DOC_E011 agent guide "Verify" lacks dot explain --json and dot doctor --json: missing dot explain --json | jq .data..., dot doctor --json | jq .data...',
    ]);
    const verified = guide.replace(
      'bun run test:docs',
      "bun run test:docs\ndot explain --json | jq '.data.plugins'\ndot doctor --json | jq '.data.diagnostics'",
    );
    expect(errorsOf(docPackage({ 'llms.txt': withDot, 'README.md': readmeWithDot, 'docs/agent-guide.md': verified }, { exports }))).toEqual([]);
  });

  it('fails when "files" does not ship a doc file or a file the docs link to', () => {
    expect(errorsOf(docPackage({}, { files: ['dist/**'] }))).toEqual([
      'DOC_E012 package.json "files" does not ship a doc file: docs/agent-guide.md, llms.txt',
      // The README links the unshipped guide, so the dead-link rule reports it too.
      'DOC_E021 dead link in a shipped doc: README.md line 87 names docs/agent-guide.md; npm does not ship the target',
    ]);
  });

  it('warns about forward-looking words outside code', () => {
    const promised = guide.replace('It has no side effects.', 'Streaming will land in v1.1.');
    expect(checkDocs(docPackage({ 'docs/agent-guide.md': promised }), readManifest(FIXTURE)).warnings).toEqual([
      'DOC_W001 forward-looking language: docs/agent-guide.md line 7 "will land", line 7 "v1.1"',
    ]);
  });
});

describe('isShipped', () => {
  it('reads files like npm: names, dir/**, globs and negations', () => {
    expect(isShipped(undefined, 'llms.txt')).toBe(true);
    expect(isShipped(['docs'], 'docs/agent-guide.md')).toBe(true);
    expect(isShipped(['docs/**'], 'docs/a/b.md')).toBe(true);
    expect(isShipped(['./llms.txt'], 'llms.txt')).toBe(true);
    expect(isShipped(['src/**', '!src/**/*.test.*'], 'src/a/b.test.ts')).toBe(false);
    expect(isShipped(['*.md'], 'docs/x.md')).toBe(false);
  });
});

describe('Markdown helpers', () => {
  it('makes GitHub slugs, with -1 on a repeated heading and backticks dropped', () => {
    const anchors = headingAnchors(
      '## 4. The verification loop\n## `dot new`\n## Setup\n## Setup\n```md\n## Not a heading\n```\n',
    );
    expect([...anchors]).toEqual(['4-the-verification-loop', 'dot-new', 'setup', 'setup-1']);
  });

  it('finds local links outside code and skips URLs', () => {
    const markdown = '[a](docs/a.md) [b](https://x.dev) `[c](c.md)`\n```md\n[d](d.md)\n```\n[e]: ./e.md';
    expect(localLinks(markdown)).toEqual([
      { href: 'docs/a.md', line: 1 },
      { href: './e.md', line: 5 },
    ]);
  });

  it('parses the journal llms.txt, the model file', () => {
    const parsed = parseLlmsTxt(readFileSync(path.join(REPO, 'packages/journal/llms.txt'), 'utf8'));
    expect(parsed.name).toBe('@arki/journal');
    expect(parsed.summary).not.toBe('');
    expect(parsed.sections.get('Import paths')?.some(line => line.includes('`@arki/journal`'))).toBe(true);
  });
});

/** A repo with one public and one private package, both with only a README. */
function repo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'arki-docs-all-'));
  const manifest = {
    sideEffects: false,
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
  };
  for (const [name, isPrivate] of [
    ['open', false],
    ['closed', true],
  ] as const) {
    const dir = path.join(root, 'packages', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ ...manifest, name: `@arki/${name}`, private: isPrivate }),
    );
    writeFileSync(path.join(dir, 'turbo.json'), JSON.stringify({ tags: ['foundation'] }));
    writeFileSync(path.join(dir, 'README.md'), '# x\n');
  }
  return root;
}

describe('library-check scope', () => {
  it('checks docs on public packages only', () => {
    const root = repo();
    expect(checkLibrary(path.join(root, 'packages', 'closed')).errors).toEqual([]);
    const open = checkAll(root, []).errors;
    expect(new Set(open.map(item => item.package))).toEqual(new Set(['@arki/open']));
    expect(open.map(item => item.error.split(' ')[0])).toEqual([
      'DOC_E017',
      'DOC_E014',
      'DOC_E015',
      'DOC_E016',
      'DOC_E002',
      'DOC_E003',
      'DOC_E013',
    ]);
  });

  it('lets a baselined doc error pass and fails once it is fixed, so the baseline only shrinks', () => {
    const root = repo();
    const entry = { package: '@arki/open', error: 'DOC_E002 no llms.txt', reason: 'docs backlog' };
    expect(checkAll(root, [entry]).stale).toEqual([]);
    writeFileSync(path.join(root, 'packages', 'open', 'llms.txt'), '# @arki/open\n');
    expect(checkAll(root, [entry]).stale).toEqual([entry]);
  });
});

describe('Now-tier doc rules', () => {
  const problems = (edit: Record<string, string | null>): string[] => errorsOf(docPackage(edit));
  const readme = readFileSync(path.join(FIXTURE, 'README.md'), 'utf8');

  it('asks for CHANGELOG.md, LICENSE and AGENTS.md by name', () => {
    // Why: npm shows these files first; a package that lacks one looks abandoned.
    expect(problems({ 'CHANGELOG.md': null, LICENSE: null, 'AGENTS.md': null })).toEqual([
      'DOC_E014 no CHANGELOG.md',
      'DOC_E015 no LICENSE',
      'DOC_E016 no AGENTS.md',
    ]);
  });

  it('wants Install then Quick start first, and the rest anywhere', () => {
    // Why: every README answers the same questions in the same order, for people and agents alike.
    const body = readme.replace('## Install\n', '## Intro\n\nText.\n\n## Install\n');
    expect(problems({ 'README.md': body }).join('\n')).toContain(
      'DOC_E017 README H2s missing or misordered: the first H2s are Intro',
    );
    const gone = readme.replace('## Support', '## Help');
    expect(problems({ 'README.md': gone })).toEqual(['DOC_E017 README H2s missing or misordered: missing Support']);
    const late = readme.replace('## Limits', '## Zzz').replace('## Support', '## Limits\n\nx\n\n## Support');
    expect(problems({ 'README.md': late })).toEqual([]);
    // Common tasks may come straight after the quick start, before the reference sections.
    const tasksFirst = readme.replace('## When not to use this', '## Common tasks\n\nx\n\n## When not to use this');
    expect(problems({ 'README.md': tasksFirst })).toEqual([]);
    const swapped = readme.replace('## Install\n', '## Installx\n').replace('## Quick start\n', '## Install\n').replace('## Installx\n', '## Quick start\n');
    expect(problems({ 'README.md': swapped }).join('\n')).toContain('the first H2s are Quick start, Install');
  });

  it('wants the AGENTS.md role line and its three sections', () => {
    // Why: an agent reads AGENTS.md first and must learn where laws, tasks and the map live.
    const result = problems({ 'AGENTS.md': '# Agents\n\n## Laws\n' });
    expect(result).toEqual([
      'DOC_E018 AGENTS.md lacks the role line or a required section: line 1 is not "AGENTS.md = laws, docs/agent-guide.md = tasks, llms.txt = map."',
      'DOC_E018 AGENTS.md lacks the role line or a required section: missing Changing this package, Verify',
    ]);
  });

  it('wants a law check for every law tagged *(types)*, and a tag for every law check', () => {
    // Why: the tag promises that breaking the law does not compile; only a check in laws.test-d.ts keeps that promise.
    const agents = readFileSync(path.join(FIXTURE, 'AGENTS.md'), 'utf8').replace(
      '## Laws\n',
      '## Laws\n\n1. Match on the code. *(types: `isError()` takes the code)*\n2. Await every write.\n3. Events are frozen,\n   all the way down. *(types)*\n\nNot a law *(types)*\n',
    );
    const dir = docPackage({ 'AGENTS.md': agents });
    expect(errorsOf(dir)).toEqual([
      'DOC_E024 the *(types)* laws in AGENTS.md differ from the law checks in src/laws.test-d.ts: law 1, law 3 tagged, no check in src/laws.test-d.ts',
    ]);
    mkdirSync(path.join(dir, 'src'));
    writeFileSync(
      path.join(dir, 'src/laws.test-d.ts'),
      "it('law 1: a typo does not compile', () => {});\nit('law 2: awaited', () => {});\nit(\n  'law 3: frozen', () => {});\n",
    );
    expect(errorsOf(dir)).toEqual([
      'DOC_E024 the *(types)* laws in AGENTS.md differ from the law checks in src/laws.test-d.ts: law 2 checked in src/laws.test-d.ts, not tagged',
    ]);
  });

  it('bans soft words in prose but not in code', () => {
    // Why: claims like "just" and "easy" promise what the code does not prove.
    const body = `${readme}\nIt is simply easy. Use \`just\` here.\n\n\`\`\`ts\nconst might = 1;\n\`\`\`\n`;
    expect(problems({ 'README.md': body }).map(line => line.replaceAll(/ line \d+/g, ' line N'))).toEqual([
      'DOC_E019 banned word in README, docs or llms.txt: README.md line N "simply", line N "easy"',
    ]);
    expect(problems({ 'docs/agent-guide.md': `${guide}\nThis is robust.\n` })).toEqual([
      expect.stringContaining('DOC_E019 banned word in README, docs or llms.txt: docs/agent-guide.md'),
    ]);
  });

  it('finds the own version as a string literal in src, except src/version.ts', () => {
    // Why: a hard-coded version goes stale at the next release and lies to users.
    const dir = docPackage({}, { version: '1.2.3' });
    mkdirSync(path.join(dir, 'src'));
    writeFileSync(path.join(dir, 'src/index.ts'), "export const a = '1.2.3';\nexport const b = '1.2.30';\n");
    writeFileSync(path.join(dir, 'src/version.ts'), "export const version = '1.2.3';\n");
    expect(checkSource(dir).errors).toEqual([expect.stringMatching(/^SRC_E001 .*: src\/index\.ts line 1$/)]);
  });
});

describe('shipped-doc warnings', () => {
  const readme = readFileSync(path.join(FIXTURE, 'README.md'), 'utf8');
  const hitsOf = (dir: string, rule: string): string[] =>
    checkDocs(dir, readManifest(dir)).errors.filter(error => error.startsWith(rule));

  it('DOC_E020 names an internal reference, and a decision-id lookalike does not hit', () => {
    const dirty = `${readme}\nSee packages/db/src and decision A-05 (Task 4, RFC §3) from the PodHop team.\n`;
    const hits = hitsOf(docPackage({ 'README.md': dirty }), 'DOC_E020');
    expect(hits.map(hit => /"([^"]+)"/.exec(hit)?.[1])).toEqual(['packages/db/', 'A-05', 'Task 4', 'RFC §', 'PodHop']);
    expect(hits[0]).toContain('a public reader cannot follow it');
    const clean = `${readme}\nThe code ARKI_DOT_E001 targets ES2022, UTF-8, H1 and D1 (Cloudflare).\n`;
    expect(hitsOf(docPackage({ 'README.md': clean }), 'DOC_E020')).toEqual([]);
  });

  it('DOC_E021 reports a link and a path whose target npm does not ship, not a fence from= source', () => {
    const body = `${readme}\n[plan](notes/plan.md)\n\n\`\`\`ts from="examples/a.ts#a"\n\`\`\`\n\nSee \`notes/plan.md\`.\n`;
    const dir = docPackage({ 'README.md': body });
    mkdirSync(path.join(dir, 'notes'));
    writeFileSync(path.join(dir, 'notes/plan.md'), '# Plan\n');
    const hits = hitsOf(dir, 'DOC_E021');
    expect(hits).toHaveLength(2);
    expect(hits.every(hit => hit.endsWith('npm does not ship the target'))).toBe(true);
    expect(hitsOf(docPackage({ 'README.md': `${readme}\n[guide](docs/agent-guide.md)\n` }), 'DOC_E021')).toEqual([]);
  });

  it('DOC_E022 compares the imports table with exports, and reads . as the package name', () => {
    const table = (rows: string): string => `# @arki/doc-package\n\n## Install\n\n## Public imports\n\n| Import | What |\n| --- | --- |\n${rows}\n`;
    const bad = hitsOf(docPackage({ 'README.md': table('| `@arki/doc-package` | all |\n| `@arki/doc-package/gone` | x |') }), 'DOC_E022');
    expect(bad).toHaveLength(2);
    expect(bad[0]).toContain('lacks @arki/doc-package/pg');
    expect(bad[1]).toContain('lists @arki/doc-package/gone');
    const good = table('| `@arki/doc-package` | all |\n| `@arki/doc-package/pg` | `@arki/doc-package/other` is not an import here |');
    expect(hitsOf(docPackage({ 'README.md': good }), 'DOC_E022')).toEqual([]);
  });

  it('DOC_E023 wants License last, a contents list on a long README, and install first', () => {
    const lateH2 = hitsOf(docPackage({ 'README.md': `${readme}\n## License\n\nMIT\n\n## Extras\n\nmore\n` }), 'DOC_E023');
    expect(lateH2).toHaveLength(1);
    expect(lateH2[0]).toContain('"Extras"');
    const long = `${readme}\n${'filler line\n'.repeat(300)}`;
    expect(hitsOf(docPackage({ 'README.md': long }), 'DOC_E023')[0]).toContain('no contents list');
    const withContents = long.replace('\n', '\n\n- [Install](#install)\n- [Quick start](#quick-start)\n\n');
    expect(hitsOf(docPackage({ 'README.md': withContents }), 'DOC_E023')).toEqual([]);
    const noInstall = readme.replace(/^## Install\n/m, '## Why\n');
    expect(hitsOf(docPackage({ 'README.md': noInstall }), 'DOC_E023')[0]).toContain('first H2 "Why"');
    expect(hitsOf(docPackage(), 'DOC_E023')).toEqual([]);
  });
});
