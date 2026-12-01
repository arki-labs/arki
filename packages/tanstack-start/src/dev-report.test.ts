import { describe, expect, it } from 'vitest';

import { formatAgentReport, thrownFields } from './dev-report.js';

// WHY: an agent fixes the code the report points at. A page can throw a value that is not an Error
// (`throw true`); it has no stack. Wrapping it in a new Error put the Copy button's own stack in the
// report, so the agent was sent to the reporter instead of the page.
describe('the dev report of what a page threw', () => {
  it('names a non-Error value and its type, and claims no stack', () => {
    const report = formatAgentReport({ where: 'browser render', traces: [], error: thrownFields(true) });

    expect(report).toContain('The page threw a non-Error value (boolean): true');
    expect(report).not.toContain('"stack"');
  });

  it('keeps a real Error whole, stack included', () => {
    const report = formatAgentReport({ where: 'browser render', traces: [], error: thrownFields(new Error('boom')) });

    expect(report).toContain('"message": "boom"');
    expect(report).toContain('"stack"');
  });
});
