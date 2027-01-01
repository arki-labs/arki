/**
 * The agent-docs rules of `arki-library-check` (lesson 13). Every public
 * package (`"private"` is not `true`) ships three files in a fixed shape:
 *
 *   README.md             the long overview, for humans
 *   llms.txt              the index an agent reads first (spec: tooling/library/README.md)
 *   docs/agent-guide.md   the model, the task map, the rules, the errors, how to verify
 *
 * Each problem is one message, `${rule} ${text}${detail}`, so a known one can
 * sit in `library-check-baseline.json` as an exact string. Rules E004-E012 on a
 * file fire only when that file exists, so a missing file is one baseline line.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import type { CheckResult } from './library-check';
import type { Manifest } from './manifest';
import { h2Sections, headings, scanFences, splitLines } from './markdown';

export const DOC_RULES = {
  DOC_E001: 'no README.md',
  DOC_E002: 'no llms.txt',
  DOC_E003: 'no docs/agent-guide.md',
  DOC_E004: 'llms.txt must start with "# @arki/<name>" then one "> " summary line',
  DOC_E005: 'llms.txt missing or misordered section',
  DOC_E006: 'llms.txt "Import paths" differs from exports',
  DOC_E007: 'llms.txt over budget (80 lines or 8 KiB)',
  DOC_E008: 'broken local link or anchor',
  DOC_E009: 'link leaves the package',
  DOC_E010: 'agent guide missing or misordered section',
  DOC_E011: 'agent guide "Verify" lacks dot explain --json and dot doctor --json',
  DOC_E012: 'package.json "files" does not ship a doc file',
  DOC_E013: 'no "test:docs" script',
  DOC_E014: 'no CHANGELOG.md',
  DOC_E015: 'no LICENSE',
  DOC_E016: 'no AGENTS.md',
  DOC_E017: 'README H2s missing or misordered',
  DOC_E018: 'AGENTS.md lacks the role line or a required section',
  DOC_E019: 'banned word in README, docs or llms.txt',
  DOC_E020: 'internal reference in a shipped doc',
  DOC_E021: 'dead link in a shipped doc',
  DOC_E022: 'README imports table differs from exports',
  DOC_E023: 'README shape',
  DOC_E024: 'the *(types)* laws in AGENTS.md differ from the law checks in src/laws.test-d.ts',
  DOC_W001: 'forward-looking language',
  DOC_W002: 'llms.txt over 60 lines',
} as const;
export type DocRule = keyof typeof DOC_RULES;

export const SRC_RULES = {
  SRC_E001: 'string literal equals the package version; read it from package.json or a generated src/version.ts',
} as const;
export type SrcRule = keyof typeof SRC_RULES;

/**
 * The README H2s every public package has, defined once for the whole repo
 * (library-check and the release readiness table both read this array). The
 * first two must be the first two H2s, in this order, so a reader always
 * installs and runs something before anything else; the rest may sit
 * anywhere (a package puts its common tasks next, before the reference). Body text is free: this is a minimum, not a template.
 */
export const README_SECTIONS = [
  'Install',
  'Quick start',
  'When not to use this',
  'Runtime support',
  'Public imports',
  'Failure behaviour',
  'Limits',
  'Documentation',
  'Support',
] as const;
/** How many of `README_SECTIONS` must open the README, in order. */
const README_LEAD = 2;

/** Why a README's H2 list breaks the standard, or `undefined` when it keeps it. */
export function readmeSectionProblem(h2s: readonly string[]): string | undefined {
  const lower = h2s.map(text => text.trim().toLowerCase());
  const wanted = README_SECTIONS.map(name => name.toLowerCase());
  const missing = README_SECTIONS.filter((_, index) => !lower.includes(wanted[index] ?? ''));
  if (missing.length > 0) return `missing ${missing.join(', ')}`;
  const lead = wanted.slice(0, README_LEAD);
  if (lead.some((name, index) => lower[index] !== name)) {
    return `the first H2s are ${h2s.slice(0, README_LEAD).join(', ')}, want ${README_SECTIONS.slice(0, README_LEAD).join(', ')}`;
  }
  return undefined;
}

const AGENTS_ROLE_LINE = 'AGENTS.md = laws, docs/agent-guide.md = tasks, llms.txt = map.';
const AGENTS_SECTIONS = ['Laws', 'Changing this package', 'Verify'] as const;
/** Words that promise or hedge instead of stating; matched whole, any case. */
const BANNED_WORDS = /\b(?:simply|just|easy|powerful|blazing|seamless|robust|leverage|might|should probably)\b/gi;

/** The H2s of `llms.txt`, in order. `## Optional` may follow them; nothing else may. */
export const LLMS_SECTIONS = ['Import paths', 'Start here', 'By task', 'Rules that bite'] as const;
/** The H2s of the agent guide, in order. Other H2s may sit between them. */
export const GUIDE_SECTIONS = ['The model', 'Task map', 'Rules that bite', 'Errors', 'Verify'] as const;

const LLMS = 'llms.txt';
const GUIDE = 'docs/agent-guide.md';
const OPTIONAL = 'Optional';
export const LLMS_MAX_LINES = 80;
const LLMS_WARN_LINES = 60;
export const LLMS_MAX_BYTES = 8192;
/** A heuristic for promises the code does not keep yet; a warning only. */
const FORWARD_LOOKING = /\b(?:future|will land|v1\.1|coming soon|deferred|not yet)\b/gi;

function message(rule: DocRule, detail = ''): string {
  return `${rule} ${DOC_RULES[rule]}${detail}`;
}

export type LlmsTxt = {
  /** The H1 text (`@arki/journal`); empty when line 1 is not an H1. */
  readonly name: string;
  /** The first `> ` line after the H1, without the marker; empty when there is none. */
  readonly summary: string;
  /** H2 text to the raw lines under it. */
  readonly sections: ReadonlyMap<string, readonly string[]>;
};

export function parseLlmsTxt(text: string): LlmsTxt {
  const lines = splitLines(text);
  const name = /^# (.+)$/.exec(lines[0] ?? '')?.[1]?.trim() ?? '';
  const first = lines.slice(1).find(line => line.trim() !== '') ?? '';
  return { name, summary: first.startsWith('> ') ? first.slice(2).trim() : '', sections: h2Sections(text) };
}

/** GitHub's heading slug: the rendered text, lower-cased, punctuation dropped, each space a dash. */
function slug(heading: string): string {
  return heading
    .replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/<[^>]+>/g, '')
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replaceAll(' ', '-');
}

/** Every anchor a link may target in this file: heading slugs (`-1`, `-2` on repeats) and HTML `id`/`name`. */
export function headingAnchors(markdown: string): ReadonlySet<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  for (const heading of headings(markdown)) {
    const base = slug(heading.text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${String(count)}`);
  }
  for (const { text } of scanFences(markdown).prose) {
    for (const match of text.matchAll(/<a\s[^>]*\b(?:id|name)="([^"]+)"/g)) {
      if (match[1] !== undefined) anchors.add(match[1]);
    }
  }
  return anchors;
}

const INLINE_LINK = /!?\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const REFERENCE_DEFINITION = /^ {0,3}\[[^\]]+\]:\s*(\S+)/;
const SCHEME = /^[a-z][a-z\d+.-]*:/i;

/** Every link target outside code (fences and inline code spans), with its line. */
function allLinks(markdown: string): { href: string; line: number }[] {
  return scanFences(markdown).prose.flatMap(({ text, line }) => {
    const prose = text.replaceAll(/(`+)[^`]*\1/g, '');
    const hrefs = [...prose.matchAll(INLINE_LINK)].map(match => match[1] ?? '');
    const reference = REFERENCE_DEFINITION.exec(prose)?.[1];
    if (reference !== undefined) hrefs.push(reference);
    return hrefs.filter(href => href !== '').map(href => ({ href: href.replaceAll(/^<|>$/g, ''), line }));
  });
}

/** Links with no URL scheme: files and `#anchors` in this package. */
export function localLinks(markdown: string): readonly { href: string; line: number }[] {
  return allLinks(markdown).filter(link => !SCHEME.test(link.href));
}

/** `%20` and friends decoded; a malformed escape stays as written (and then resolves to nothing). */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Checks one doc file's links. Returns the problems and the package files it links to. */
function checkLinks(dir: string, file: string, markdown: string): { errors: string[]; targets: string[] } {
  const errors: string[] = [];
  const targets: string[] = [];
  for (const { href } of allLinks(markdown)) {
    if (SCHEME.test(href)) {
      // External links are checked for syntax only, never fetched.
      if (/^https?:/i.test(href) && !URL.canParse(href)) errors.push(message('DOC_E008', `: ${file} links ${href}`));
      continue;
    }
    const hash = href.indexOf('#');
    const target = hash === -1 ? href : href.slice(0, hash);
    const anchor = hash === -1 ? '' : decoded(href.slice(hash + 1)).toLowerCase();
    if (target.startsWith('/')) {
      errors.push(message('DOC_E009', `: ${file} links ${href}`));
      continue;
    }
    const absolute = target === '' ? path.join(dir, file) : path.resolve(path.dirname(path.join(dir, file)), target);
    const relative = path.relative(dir, decoded(absolute));
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      errors.push(message('DOC_E009', `: ${file} links ${href}`));
      continue;
    }
    if (!existsSync(path.join(dir, relative))) {
      errors.push(message('DOC_E008', `: ${file} links ${href}`));
      continue;
    }
    if (target !== '' && statSync(path.join(dir, relative)).isFile()) targets.push(relative.split(path.sep).join('/'));
    if (anchor !== '' && relative.endsWith('.md')) {
      const body = target === '' ? markdown : readFileSync(path.join(dir, relative), 'utf8');
      if (!headingAnchors(body).has(anchor)) errors.push(message('DOC_E008', `: ${file} links ${href}`));
    }
  }
  return { errors, targets };
}

function forwardLooking(file: string, markdown: string): string[] {
  const hits = scanFences(markdown).prose.flatMap(({ text, line }) =>
    [...text.matchAll(FORWARD_LOOKING)].map(match => `${String(line)} "${match[0]}"`),
  );
  return hits.length === 0 ? [] : [message('DOC_W001', `: ${file} line ${hits.join(', line ')}`)];
}

/** `@arki/<name>` and `@arki/<name>/<sub>` written in backticks, as `exports` keys (`.`, `./sub`). */
function namedSubpaths(lines: readonly string[], name: string): Set<string> {
  const subpaths = new Set<string>();
  for (const line of lines) {
    for (const match of line.matchAll(/`([^`]+)`/g)) {
      const spec = match[1] ?? '';
      if (spec === name) subpaths.add('.');
      else if (spec.startsWith(`${name}/`)) subpaths.add(`./${spec.slice(name.length + 1)}`);
    }
  }
  return subpaths;
}

function checkLlms(dir: string, manifest: Manifest, text: string): CheckResult & { targets: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const llms = parseLlmsTxt(text);
  const lines = splitLines(text);

  if (lines[0] !== `# ${manifest.name}`) errors.push(message('DOC_E004', `: line 1 is not "# ${manifest.name}"`));
  else if (llms.summary === '') errors.push(message('DOC_E004', ': no "> " line after the title'));

  const found = [...llms.sections.keys()];
  const wanted: string[] = [...LLMS_SECTIONS, ...(found.at(-1) === OPTIONAL ? [OPTIONAL] : [])];
  if (found.join('\n') !== wanted.join('\n')) {
    errors.push(message('DOC_E005', `: found ${found.length === 0 ? 'none' : found.join(', ')}`));
  }

  const imports = llms.sections.get('Import paths');
  if (imports) {
    const named = namedSubpaths(imports, manifest.name);
    const exported = Object.keys(manifest.exports).filter(key => key !== './package.json' && !key.includes('*'));
    const missing = exported.filter(key => !named.has(key)).toSorted();
    const extra = [...named].filter(key => !exported.includes(key)).toSorted();
    if (missing.length > 0 || extra.length > 0) {
      const parts = [
        ...(missing.length > 0 ? [`missing ${missing.join(', ')}`] : []),
        ...(extra.length > 0 ? [`extra ${extra.join(', ')}`] : []),
      ];
      errors.push(message('DOC_E006', `: ${parts.join('; ')}`));
    }
  }

  const count = text.endsWith('\n') ? lines.length - 1 : lines.length;
  const bytes = Buffer.byteLength(text, 'utf8');
  if (count > LLMS_MAX_LINES || bytes > LLMS_MAX_BYTES) {
    errors.push(message('DOC_E007', `: ${String(count)} lines, ${String(bytes)} bytes`));
  } else if (count > LLMS_WARN_LINES) {
    warnings.push(message('DOC_W002', `: ${String(count)} lines`));
  }

  const links = checkLinks(dir, LLMS, text);
  errors.push(...links.errors);
  warnings.push(...forwardLooking(LLMS, text));
  return { errors, warnings, targets: links.targets };
}

/** `dot <verb> --json`, then a `jq` path under `.data`, on one line. */
function namesDotCommand(lines: readonly string[], verb: 'explain' | 'doctor'): boolean {
  const command = new RegExp(String.raw`dot ${verb}\b[^\n]*--json[^\n]*\|\s*jq\b[^\n]*\.data\b`);
  return lines.some(line => command.test(line));
}

function checkGuide(dir: string, manifest: Manifest, text: string): CheckResult & { targets: string[] } {
  const errors: string[] = [];
  const sections = h2Sections(text);
  const found = [...sections.keys()];

  const missing = GUIDE_SECTIONS.filter(name => !sections.has(name));
  if (missing.length > 0) {
    errors.push(message('DOC_E010', `: missing ${missing.join(', ')}`));
  } else {
    const required = new Set<string>(GUIDE_SECTIONS);
    const order = found.filter(name => required.has(name));
    if (order.join('\n') !== GUIDE_SECTIONS.join('\n')) {
      errors.push(message('DOC_E010', `: order is ${order.join(', ')}`));
    }
  }

  const verify = sections.get('Verify');
  if (verify && './dot' in manifest.exports) {
    const absent = (['explain', 'doctor'] as const)
      .filter(verb => !namesDotCommand(verify, verb))
      .map(verb => `dot ${verb} --json | jq .data...`);
    if (absent.length > 0) errors.push(message('DOC_E011', `: missing ${absent.join(', ')}`));
  }

  const links = checkLinks(dir, GUIDE, text);
  errors.push(...links.errors);
  return { errors, warnings: forwardLooking(GUIDE, text), targets: links.targets };
}

/** Turns one `files` pattern into a test, the way npm reads it: a name also ships everything under it. */
function filesPattern(pattern: string): RegExp {
  const clean = pattern.replace(/^\.?\//, '').replace(/\/+$/, '');
  const source = clean
    .split(/(\*\*\/|\*\*|\*|\?)/)
    .map(part => {
      if (part === '**/') return '(?:.*/)?';
      if (part === '**') return '.*';
      if (part === '*') return '[^/]*';
      if (part === '?') return '[^/]';
      return part.replaceAll(/[.+^${}()|[\]\\]/g, String.raw`\$&`);
    })
    .join('');
  return new RegExp(`^${source}(?:/.*)?$`);
}

/** True when npm would pack `file` (package-relative, `/`-separated) under this `files` list. */
export function isShipped(files: readonly string[] | undefined, file: string): boolean {
  if (files === undefined) return true;
  let shipped = false;
  for (const entry of files) {
    const negated = entry.startsWith('!');
    if (filesPattern(negated ? entry.slice(1) : entry).test(file)) shipped = !negated;
  }
  return shipped;
}

/**
 * DOC_E020: references a public reader cannot follow. One entry per kind; add a
 * pattern here to extend the rule. Decision ids need a known prefix (A, C, D, F),
 * and a bare id needs two digits so `D1`, `F1` and `A4` are not read as decisions.
 */
export const INTERNAL_REFERENCES = [
  { kind: 'monorepo path', pattern: /(?<![\w/.@-])(?:packages\/[\w.-]+\/|tooling\/|apps\/|docs\/(?:rfcs|arki|plans)\/)/g },
  { kind: 'decision id', pattern: /(?<![\w-])(?!C(?:89|99|11|17|23)\b)[ACDF](?:-\d{1,3}|\d{2,3})(?![\w-])/g },
  { kind: 'task or plan word', pattern: /\bslice \d|\bT\d+\.\d+\b|\bTask \d|\blesson-\d+ plan|Plan §|RFC §/g },
  { kind: 'private name', pattern: /\b(?:Storyjamas|avocabo|games-platform|PodHop)\b|@fleet\/|fork\.works/g },
] as const;

function internalReferences(file: string, markdown: string): string[] {
  return splitLines(markdown).flatMap((text, index) =>
    INTERNAL_REFERENCES.flatMap(({ kind, pattern }) =>
      [...text.matchAll(pattern)].map(match =>
        message('DOC_E020', `: ${file} line ${String(index + 1)} ${kind} "${match[0]}"; a public reader cannot follow it`),
      ),
    ),
  );
}

/** Folders never read: they are not part of what a reader gets. */
const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.git', '.work']);
/** npm packs these whatever `files` says. */
const ALWAYS_PACKED = /^(?:README|CHANGELOG|LICENSE|LICENCE)(?:\.[a-z]+)?$/i;

/** True when npm would pack `file` (package-relative): always-packed root files, or `files` says so. */
function packs(manifest: Manifest, file: string): boolean {
  return (!file.includes('/') && ALWAYS_PACKED.test(file)) || isShipped(manifest.files, file);
}

/** The Markdown files and `llms.txt` this package ships, package-relative with `/`. */
function shippedDocs(dir: string, manifest: Manifest): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && (/\.md$/i.test(entry.name) || entry.name === LLMS))
    .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter(file => !file.split('/').some(part => SKIPPED_DIRS.has(part)) && packs(manifest, file))
    .toSorted();
}

/** A path written in code spans: has a `/` and ends in `.md` or `.txt`. */
const PATH_REFERENCE = /^(?:\.{1,2}\/)?(?:[\w.-]+\/)+[\w.-]+\.(?:md|txt)(?:#\S*)?$/;

/** DOC_E021. Links are skipped in llms.txt and the guide: DOC_E008, E009 and E012 already cover them. */
function deadLinks(dir: string, manifest: Manifest, file: string, markdown: string): string[] {
  const fileDir = path.dirname(path.join(dir, file));
  const dead = (resolved: string): boolean => {
    const relative = path.relative(dir, resolved).split(path.sep).join('/');
    if (relative.startsWith('..') || path.isAbsolute(relative)) return true;
    return !(existsSync(resolved) && statSync(resolved).isFile() && packs(manifest, relative));
  };
  const report = (line: number, kind: string, ref: string): string =>
    message('DOC_E021', `: ${file} line ${String(line)} ${kind} ${ref}; npm does not ship the target`);
  const out: string[] = [];
  if (file !== LLMS && file !== GUIDE) {
    for (const { href, line } of localLinks(markdown)) {
      const target = decoded(href.split('#')[0] ?? '');
      if (target === '') continue;
      const resolved = target.startsWith('/') ? path.join(dir, target) : path.resolve(fileDir, target);
      if (target.startsWith('/') || dead(resolved)) out.push(report(line, 'links', href));
    }
  }
  // A fence's from= source is not checked: renderers hide the info string and inline the code, so a reader never follows it.
  const { prose } = scanFences(markdown);
  for (const { text, line } of prose) {
    for (const match of text.matchAll(/`([^`]+)`/g)) {
      const ref = match[1] ?? '';
      if (!PATH_REFERENCE.test(ref)) continue;
      const target = ref.split('#')[0] ?? ref;
      if (dead(path.resolve(dir, target)) && dead(path.resolve(fileDir, target))) out.push(report(line, 'names', ref));
    }
  }
  return out;
}

/** The import paths a table row or list item names: the code spans before its first ` | `, ` — ` or ` - ` separator. */
function importsOnLine(line: string): string[] {
  const body = line.replace(/^\s*(?:\||[-*])\s*/, '');
  const head = body.split(/ [|—–-] /)[0] ?? body;
  return [...head.matchAll(/`([^`]+)`/g)].map(match => match[1] ?? '');
}

/** DOC_E022: the README imports table and `exports` list the same subpaths. */
function importsTable(manifest: Manifest, readme: string): string[] {
  const heading = headings(readme).find(item => item.level === 2 && /\bimports?\b/i.test(item.text));
  if (heading === undefined) return [];
  const lines = h2Sections(readme).get(heading.text) ?? [];
  const listed = new Set(lines.flatMap(importsOnLine).filter(spec => spec === manifest.name || spec.startsWith(`${manifest.name}/`)));
  const exported = Object.keys(manifest.exports).filter(key => key !== './package.json' && !key.includes('*'));
  const specOf = (key: string): string => (key === '.' ? manifest.name : `${manifest.name}/${key.slice(2)}`);
  const exportedSpecs = new Set(exported.map(specOf));
  const missing = exported.map(specOf).filter(spec => !listed.has(spec));
  const extra = [...listed].filter(spec => !exportedSpecs.has(spec));
  const where = `README.md line ${String(heading.line)} "${heading.text}"`;
  return [
    ...(missing.length > 0 ? [message('DOC_E022', `: ${where} lacks ${missing.toSorted().join(', ')}`)] : []),
    ...(extra.length > 0 ? [message('DOC_E022', `: ${where} lists ${extra.toSorted().join(', ')}, which exports does not have`)] : []),
  ];
}

const README_CONTENTS_LINES = 40;
const README_LONG = 300;
const INSTALL_COMMAND = /\b(?:(?:bun|npm|pnpm|yarn) (?:add|install|i)|deno add|npx jsr add)\b/;

/** DOC_E023: License last, a contents list on a long README, install before the first example. */
function readmeShape(readme: string): string[] {
  const out: string[] = [];
  const h2s = headings(readme).filter(item => item.level === 2);
  const license = h2s.findIndex(item => item.text.trim().toLowerCase() === 'license');
  const after = license === -1 ? [] : h2s.slice(license + 1);
  if (after.length > 0) {
    const names = after.map(item => `"${item.text}" line ${String(item.line)}`).join(', ');
    out.push(message('DOC_E023', `: README.md has ${names} after "License"; only the footer may follow it`));
  }
  const lines = splitLines(readme);
  const count = readme.endsWith('\n') ? lines.length - 1 : lines.length;
  if (count > README_LONG) {
    const anchors = lines.slice(0, README_CONTENTS_LINES).filter(text => /\]\(#[^)]+\)/.test(text)).length;
    if (anchors < 2) {
      out.push(message('DOC_E023', `: README.md is ${String(count)} lines and has no contents list in its first ${String(README_CONTENTS_LINES)}`));
    }
  }
  const first = h2s[0];
  if (first !== undefined && !/^install/i.test(first.text.trim())) {
    const section = (h2Sections(readme).get(first.text) ?? []).join('\n');
    const { fences, prose } = scanFences(section);
    const marks = [
      ...prose.map(item => ({ line: item.line, installs: INSTALL_COMMAND.test(item.text), fence: false })),
      ...fences.map(item => ({ line: item.line, installs: item.body.some(text => INSTALL_COMMAND.test(text)), fence: true })),
    ].toSorted((a, b) => a.line - b.line);
    const decisive = marks.find(item => item.installs || item.fence);
    if (decisive?.installs !== true) {
      out.push(message('DOC_E023', `: README.md first H2 "${first.text}" (line ${String(first.line)}) is not Install and shows no install command before its first example`));
    }
  }
  return out;
}

function readIfExists(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

/** Text outside fences and inline code, with line numbers. */
function proseOutsideCode(markdown: string): { text: string; line: number }[] {
  return scanFences(markdown).prose.map(({ text, line }) => ({ text: text.replaceAll(/(`+)[^`]*\1/g, ''), line }));
}

function bannedWords(file: string, markdown: string): string[] {
  const hits = proseOutsideCode(markdown).flatMap(({ text, line }) =>
    [...text.matchAll(BANNED_WORDS)].map(match => `${String(line)} "${match[0].toLowerCase()}"`),
  );
  return hits.length === 0 ? [] : [message('DOC_E019', `: ${file} line ${hits.join(', line ')}`)];
}

/** Every `.md` and `.txt` file under `docs/`, package-relative with `/`. */
function docsFiles(dir: string): string[] {
  const root = path.join(dir, 'docs');
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(?:md|txt)$/.test(entry.name))
    .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .toSorted();
}

/** The start of a numbered law: `3. `. */
const LAW_START = /^(\d+)\.\s/;
/** A law that ends with `*(types)*` or `*(types: <which part>)*`. */
const TYPES_TAG = /\*\(types(?::.*)?\)\*$/;
/** A check in `src/laws.test-d.ts`: `it('law 3: ...'`. */
const LAW_CHECK = /\bit\(\s*['"`]law (\d+):/g;
const LAWS_TEST = 'src/laws.test-d.ts';

function lawList(laws: number[]): string {
  return laws.map(law => `law ${String(law)}`).join(', ');
}

/**
 * DOC_E024: a law the compiler holds has a check that proves it, and a check proves a
 * tagged law. The tag promises "this does not compile when broken"; without the check
 * nothing keeps that promise, and a check for an untagged law hides a law that lost its tag.
 */
export function lawChecks(dir: string, agents: string): string[] {
  // A law may wrap over several lines: it runs until the next law or a blank line.
  const laws: { number: number; text: string }[] = [];
  let current: { number: number; text: string } | undefined;
  for (const raw of h2Sections(agents).get('Laws') ?? []) {
    const line = raw.trim();
    const start = LAW_START.exec(line)?.[1];
    if (start !== undefined) {
      current = { number: Number(start), text: line };
      laws.push(current);
    } else if (line === '') {
      current = undefined;
    } else if (current !== undefined) {
      current.text = `${current.text} ${line}`;
    }
  }
  const tagged = laws.filter(law => TYPES_TAG.test(law.text)).map(law => law.number);
  const source = readIfExists(path.join(dir, LAWS_TEST));
  const checked = source === undefined ? [] : [...source.matchAll(LAW_CHECK)].map(match => Number(match[1]));
  const unchecked = tagged.filter(law => !checked.includes(law));
  const untagged = [...new Set(checked)].filter(law => !tagged.includes(law));
  return [
    ...(unchecked.length > 0 ? [message('DOC_E024', `: ${lawList(unchecked)} tagged, no check in ${LAWS_TEST}`)] : []),
    ...(untagged.length > 0 ? [message('DOC_E024', `: ${lawList(untagged)} checked in ${LAWS_TEST}, not tagged`)] : []),
  ];
}

function checkAgents(text: string): string[] {
  const errors: string[] = [];
  const first = splitLines(text).find(line => line.trim() !== '');
  if (first?.trim() !== AGENTS_ROLE_LINE) errors.push(message('DOC_E018', `: line 1 is not "${AGENTS_ROLE_LINE}"`));
  const sections = h2Sections(text);
  const missing = AGENTS_SECTIONS.filter(name => !sections.has(name));
  if (missing.length > 0) errors.push(message('DOC_E018', `: missing ${missing.join(', ')}`));
  return errors;
}

export function checkDocs(dir: string, manifest: Manifest): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const shipped: string[] = [];

  const readme = readIfExists(path.join(dir, 'README.md'));
  if (readme === undefined) {
    errors.push(message('DOC_E001'));
  } else {
    const problem = readmeSectionProblem(
      headings(readme)
        .filter(heading => heading.level === 2)
        .map(heading => heading.text),
    );
    if (problem !== undefined) errors.push(message('DOC_E017', `: ${problem}`));
    errors.push(...bannedWords('README.md', readme));
  }
  if (!existsSync(path.join(dir, 'CHANGELOG.md'))) errors.push(message('DOC_E014'));
  if (!existsSync(path.join(dir, 'LICENSE'))) errors.push(message('DOC_E015'));
  const agents = readIfExists(path.join(dir, 'AGENTS.md'));
  if (agents === undefined) errors.push(message('DOC_E016'));
  else errors.push(...checkAgents(agents), ...lawChecks(dir, agents));
  for (const file of docsFiles(dir)) errors.push(...bannedWords(file, readFileSync(path.join(dir, file), 'utf8')));

  const llms = readIfExists(path.join(dir, LLMS));
  if (llms === undefined) {
    errors.push(message('DOC_E002'));
  } else {
    const result = checkLlms(dir, manifest, llms);
    errors.push(...result.errors, ...bannedWords(LLMS, llms));
    warnings.push(...result.warnings);
    shipped.push(LLMS, ...result.targets);
  }

  const guide = readIfExists(path.join(dir, GUIDE));
  if (guide === undefined) {
    errors.push(message('DOC_E003'));
  } else {
    const result = checkGuide(dir, manifest, guide);
    errors.push(...result.errors);
    warnings.push(...result.warnings);
    shipped.push(GUIDE, ...result.targets);
  }

  // npm always packs the README, so a link to it never needs a `files` entry.
  const unshipped = [...new Set(shipped)]
    .filter(file => file !== 'README.md' && !isShipped(manifest.files, file))
    .toSorted();
  if (unshipped.length > 0) errors.push(message('DOC_E012', `: ${unshipped.join(', ')}`));

  if (readme !== undefined) errors.push(...importsTable(manifest, readme), ...readmeShape(readme));
  // CHANGELOG.md is release history: old entries keep the words and links they shipped with.
  for (const file of shippedDocs(dir, manifest).filter(file => file !== 'CHANGELOG.md')) {
    const text = readFileSync(path.join(dir, file), 'utf8');
    errors.push(...internalReferences(file, text), ...deadLinks(dir, manifest, file, text));
  }

  const script = manifest.scripts['test:docs'];
  if (script === undefined) errors.push(message('DOC_E013', ': add "test:docs": "arki-doc-examples"'));
  else if (!script.startsWith('arki-doc-examples')) errors.push(message('DOC_E013', ': it must run arki-doc-examples'));

  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

const versionSchema = z.object({ version: z.string().min(1) });
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;

/** Package-relative `src/**` code files, `/`-separated. */
function sourceFiles(dir: string): string[] {
  const root = path.join(dir, 'src');
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && SOURCE_FILE.test(entry.name))
    .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .toSorted();
}

/**
 * SRC_E001: a string literal equal to the package's own version. It goes stale
 * on the next release. `src/version.ts` is the generated place for it.
 */
export function checkSource(dir: string): CheckResult {
  const version = versionSchema.safeParse(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')));
  if (!version.success) return { errors: [], warnings: [] };
  const literal = new RegExp(
    String.raw`(['"\x60])${version.data.version.replaceAll(/[.+^${}()|[\]\\]/g, String.raw`\$&`)}\1`,
  );
  const errors = sourceFiles(dir)
    .filter(file => file !== 'src/version.ts')
    .flatMap(file => {
      const lines = splitLines(readFileSync(path.join(dir, file), 'utf8'));
      const hits = lines.flatMap((text, index) => (literal.test(text) ? [String(index + 1)] : []));
      return hits.length === 0 ? [] : [`SRC_E001 ${SRC_RULES.SRC_E001}: ${file} line ${hits.join(', line ')}`];
    });
  return { errors, warnings: [] };
}
