import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import type { TsErrorCode } from './index.js';
import { TS_ERROR_CODES, TsError } from './index.js';
import { expectImportPure, runtimeImportGraph } from './testing.js';

// A small module tree on disk, shaped like an API contract that must stay browser-safe.
const root = mkdtempSync(path.join(tmpdir(), 'arki-ts-import-graph-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function write(relativePath: string, code: string): string {
  const file = path.join(root, relativePath);
  mkdirSync(path.join(file, '..'), { recursive: true });
  writeFileSync(file, code);
  return file;
}

const contract = write(
  'rpc.ts',
  [
    "import { oc } from '@orpc/contract';",
    "import type { Server } from './server';",
    "export type { Table } from './tables';",
    "import { itemSchema } from './schemas';",
    "export { other } from './other/index';",
    "import './side-effect';",
    '// import { leak } from "./commented-out";',
    '/* import { leak } from "./block-comment"; */',
    "export const voice = 'nova';",
    'export const rpc = oc.output(itemSchema);',
  ].join('\n'),
);
write('schemas.ts', "import { z } from 'zod';\nexport const itemSchema = z.object({ id: z.string() });");
write('other/index.ts', "import { itemSchema } from '../schemas';\nexport const other = itemSchema;");
write('side-effect.tsx', "import 'node:fs';");
write('server.ts', "import { os } from '@orpc/server';\nexport type Server = typeof os;");
write('tables.ts', "import { pgTable } from 'drizzle-orm/pg-core';\nexport type Table = typeof pgTable;");

describe('runtimeImportGraph', () => {
  // The point of the walk: a browser-safety test sees every package the contract would ship,
  // and only those. Type-only imports vanish at build time, so following them would report
  // server packages the browser never loads.
  it('follows runtime imports and skips type-only ones', () => {
    const { files, packages } = runtimeImportGraph(contract);
    expect(files).toEqual([
      contract,
      path.join(root, 'schemas.ts'),
      path.join(root, 'other/index.ts'),
      path.join(root, 'side-effect.tsx'),
    ]);
    expect(packages.toSorted()).toEqual(['@orpc/contract', 'node:fs', 'zod']);
  });

  it('reaches a server package as soon as a runtime import leads there', () => {
    const leaky = write('leaky.ts', "import { os } from './server';\nexport const x = os;");
    expect(runtimeImportGraph(leaky).packages).toEqual(['@orpc/server']);
  });

  it('throws on a relative import it cannot resolve', () => {
    const broken = write('broken.ts', "import { gone } from './gone';");
    expect(() => runtimeImportGraph(broken)).toThrow(/cannot resolve \.\/gone/);
    expect(thrownCode(() => runtimeImportGraph(broken))).toBe(TS_ERROR_CODES.unresolvedImport);
  });
});

/** The code of what `check` threw, or `null` when it threw no `TsError`. */
function thrownCode(check: () => unknown): TsErrorCode | null {
  try {
    check();
  } catch (error) {
    return error instanceof TsError ? error.code : null;
  }
  return null;
}

// Each way an import can fail the purity check has its own code, so an agent fixes it by code.
describe('expectImportPure codes', () => {
  it('passes a module that observes nothing', () => {
    const pure = write('pure.ts', 'export const value = 1;');
    expect(thrownCode(() => expectImportPure([pure]))).toBeNull();
  });

  it('ARKI_TS_E001: no entry paths', () => {
    expect(thrownCode(() => expectImportPure([]))).toBe(TS_ERROR_CODES.noEntryPaths);
  });

  it('ARKI_TS_E002: a runtime that does not start', () => {
    const pure = write('pure-2.ts', 'export const value = 1;');
    expect(thrownCode(() => expectImportPure([pure], { runtime: 'arki-no-such-runtime' }))).toBe(
      TS_ERROR_CODES.runtimeFailed,
    );
  });

  it('ARKI_TS_E003: an import that throws at module scope', () => {
    const throwing = write('throwing.ts', "throw new Error('boom');");
    expect(thrownCode(() => expectImportPure([throwing]))).toBe(TS_ERROR_CODES.importNotPure);
  });

  it('ARKI_TS_E004: an import that exits before the end', () => {
    const exiting = write('exiting.ts', 'process.exit(0);');
    expect(thrownCode(() => expectImportPure([exiting]))).toBe(TS_ERROR_CODES.importIncomplete);
  });
});
