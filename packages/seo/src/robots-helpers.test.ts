import { describe, expect, it } from 'vitest';

import { renderRobotsTxt } from './robots-helpers';

/** The rule lines of one `User-agent:` group, without the header. */
const groupRules = (body: string, agent: string): string[] => {
  const groups = body.split('\n\n');
  const group = groups.find(block => block.startsWith(`User-agent: ${agent}\n`));
  if (!group) throw new Error(`no group for ${agent}`);
  return group.split('\n').slice(1);
};

describe('robots.txt bot groups', () => {
  // Why: a crawler obeys only the most specific group that names it (RFC 9309 § 2.2.1).
  // A Bingbot or GPTBot group with only `Allow: /` let those bots crawl /api/ and /auth/.
  it('repeats every disallowed path in each named bot group', () => {
    const body = renderRobotsTxt({ baseUrl: 'https://example.com', disallow: ['/api/', '/auth/'] });
    for (const agent of ['*', 'Bingbot', 'GPTBot']) {
      expect(groupRules(body, agent)).toEqual(['Allow: /', 'Disallow: /api/', 'Disallow: /auth/']);
    }
  });

  it('leaves bot groups fully open when nothing is disallowed', () => {
    const body = renderRobotsTxt({ baseUrl: 'https://example.com', disallow: [] });
    expect(groupRules(body, 'ClaudeBot')).toEqual(['Allow: /']);
  });
});
