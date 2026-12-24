/**
 * The `dot` binary under Node loads a TypeScript app written for bundler
 * resolution: relative imports without an extension, folder imports, and
 * `.js` specifiers that name a `.ts` file. Apps in the workspace are written
 * this way, so without the resolve hook `dot doctor` fails on every one of
 * them under Node with `dot.app_import_failed`.
 *
 * Runs the real binary (`bin/dot.js`, which loads the built `dist/`) under
 * `node`, never Bun: Bun resolves these imports itself and would hide the gap.
 * `turbo test` builds first.
 */

import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

const PACKAGE_ROOT = path.resolve(__dirname, '..', '..', '..');
const BIN = path.join(PACKAGE_ROOT, 'bin', 'dot.js');
const KERNEL_URL = pathToFileURL(path.join(PACKAGE_ROOT, 'dist', 'index.js')).href;

const envelopeSchema = z.union([
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({
    ok: z.literal(false),
    error: z.object({
      code: z.string(),
      data: z.object({ causeCode: z.string().nullable(), causeRemediation: z.string().nullable() }).partial().optional(),
    }),
  }),
]);

let appDir: string;

beforeEach(async () => {
  appDir = await mkdtemp(path.join(tmpdir(), 'dot-cli-extensionless-'));
});

afterEach(async () => {
  await rm(appDir, { recursive: true, force: true });
});

/** Write `files` (paths relative to the app folder) and return nothing. */
async function writeApp(files: Readonly<Record<string, string>>): Promise<void> {
  for (const [file, source] of Object.entries(files)) {
    const target = path.join(appDir, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, source);
  }
}

/** Run `dot <command> --json` under Node in the app folder and parse the envelope. */
function runDot(command: 'doctor' | 'explain'): z.output<typeof envelopeSchema> {
  const result = spawnSync('node', [BIN, command, '--json'], { cwd: appDir, encoding: 'utf8' });
  return envelopeSchema.parse(JSON.parse(result.stdout));
}

/** An app file that mounts the units of `./units` (a folder import). */
const APP_SOURCE = `
import { defineApp } from '${KERNEL_URL}';
import { clock, greeting } from './units';
export const app = defineApp('extensionless').infra(clock).infra(greeting);
`;

// Each test boots a written app in a Node child process: 1 to 1.3 s here.
describe('dot under Node: bundler-style relative imports', { timeout: 30_000 }, () => {
  it('boots an app whose imports have no extension, name a folder, or name the .js of a .ts file', async () => {
    await writeApp({
      'src/app.ts': APP_SOURCE,
      'src/units/index.ts': `export { clock } from './clock';\nexport { greeting } from './greeting.js';\n`,
      'src/units/clock.ts': `import { infra } from '${KERNEL_URL}';\nexport const clock = infra({ name: 'clock', boot: () => ({}) });\n`,
      'src/units/greeting.ts': `import { infra } from '${KERNEL_URL}';\nconst name: string = 'greeting';\nexport const greeting = infra({ name, boot: () => ({}) });\n`,
    });

    expect(runDot('doctor')).toMatchObject({ ok: true });
    expect(runDot('explain')).toMatchObject({ ok: true });
  });

  it('returns dot.app_import_failed with the Bun fix when the app imports a .tsx file', async () => {
    await writeApp({
      'src/app.ts': `import { view } from './view';\nimport { defineApp } from '${KERNEL_URL}';\nexport const app = defineApp(String(view));\n`,
      'src/view.tsx': `export const view = <div />;\n`,
    });

    const envelope = runDot('doctor');
    expect(envelope).toMatchObject({
      ok: false,
      error: { code: 'dot.app_import_failed', data: { causeCode: 'ERR_UNKNOWN_FILE_EXTENSION' } },
    });
    expect(envelope.ok === false && envelope.error.data?.causeRemediation).toContain('bun --bun dot');
  });

  it('keeps reporting a relative import that names no file as dot.app_import_failed', async () => {
    await writeApp({ 'src/app.ts': `import { missing } from './missing';\nexport const app = missing;\n` });

    expect(runDot('doctor')).toMatchObject({
      ok: false,
      error: { code: 'dot.app_import_failed', data: { causeCode: 'ERR_MODULE_NOT_FOUND' } },
    });
  });
});
