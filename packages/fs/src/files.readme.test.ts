/**
 * Files-table guide code stays true: every `ts` block in docs/files-table.md
 * is copied from `examples/files/*.ts`, which the package typecheck compiles.
 * A block edited in the guide alone fails here. (The guide held the README's
 * files-table walkthrough until the README became job-first.)
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const examples = ['server.ts', 'client.ts', 'sqlite.ts'].map(file => read(`../examples/files/${file}`)).join('\n');
const blocks = [...read('../docs/files-table.md').matchAll(/```ts[^\n]*\n([\s\S]*?)```/g)].map(match => match[1]?.trim() ?? '');

describe('docs/files-table.md', () => {
  it('has ts blocks to check', () => {
    expect(blocks.length).toBeGreaterThanOrEqual(6);
  });

  it.each(blocks.map((block, index) => [index + 1, block] as const))(
    'ts block %i is a verbatim piece of the examples',
    (_index, block) => {
      expect(examples).toContain(block);
    },
  );
});
