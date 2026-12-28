import { describe, expect, it } from 'vitest';

import { defineEnv, presets, reveal, secret } from './index.js';
import * as core from './core/index.js';

describe('root entry', () => {
  it('exports defineEnv, secret, reveal and presets so one import is enough', () => {
    expect(defineEnv).toBe(core.defineEnv);
    expect(secret).toBe(core.secret);
    expect(reveal).toBe(core.reveal);
    expect(presets).toBe(core.presets);
  });
});
