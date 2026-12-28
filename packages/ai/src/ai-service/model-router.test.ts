import { describe, expect, test } from 'vitest';

import { z } from '@arki/contracts';
import { isFailure } from '@arki/failure';

import type { SpentModelCall } from './model-router';
import { InvalidOutput, NoProviderConfigured, ProviderFailed } from '../failures';
import { createFakeLLMProvider } from '../testing/index';
import { createLLMProvider } from './factory';
import { createModelRouter } from './model-router';

const planet = z.object({ planet: z.string() });

/** A local model that is down: a real Ollama client pointed at a port nothing listens on. */
const downLocal = () => createLLMProvider({ provider: 'ollama', model: 'qwen3:8b', baseURL: 'http://127.0.0.1:9', temperature: 0, maxRetries: 0 });

describe('createModelRouter', () => {
  test('the first route answers and the fallback is never called', async () => {
    const local = createFakeLLMProvider({ answers: [{ planet: 'Mars' }], provider: 'ollama', model: 'qwen3:8b' });
    const hosted = createFakeLLMProvider({ answers: [], provider: 'openai', model: 'gpt-4o-mini' });
    const llm = createModelRouter({ routes: [{ llm: local, region: 'eu' }, { llm: hosted, region: 'us' }] });
    if (isFailure(llm)) throw new Error('expected a router');

    const answer = await llm.generateStructuredResult('Name one planet.', planet);
    expect(isFailure(answer) ? answer.code : answer.value).toEqual({ planet: 'Mars' });
    expect(hosted.calls).toHaveLength(0);
    expect([llm.provider, llm.model]).toEqual(['ollama', 'qwen3:8b']);
  });

  test('a local model that is down falls back to the hosted one, and the spend hook sees what the fallback cost', async () => {
    const hosted = createFakeLLMProvider({ answers: [{ planet: 'Venus' }], provider: 'openai', model: 'gpt-4o-mini', usage: { inputTokens: 1000, outputTokens: 500 } });
    const spent: SpentModelCall[] = [];
    const planned: string[] = [];
    const llm = createModelRouter({
      routes: [{ llm: downLocal(), region: 'eu' }, { llm: hosted, region: 'us' }],
      beforeCall: call => void planned.push(`${call.provider}:${call.promptChars}`),
      afterCall: call => void spent.push(call),
    });
    if (isFailure(llm)) throw new Error('expected a router');

    const answer = await llm.generateStructuredResult('Name one planet.', planet);
    expect(answer).toMatchObject({ value: { planet: 'Venus' } });
    expect(planned).toEqual(['ollama:16', 'openai:16']);
    expect(spent).toHaveLength(1);
    expect(spent[0]?.provider).toBe('openai');
    expect(spent[0]?.price.usd).toBeGreaterThan(0);
  });

  // Data residency: a workspace that must stay in the EU is never served from elsewhere, even when the EU model is down.
  test('a route outside the allowed regions is never called, even when every allowed route is down', async () => {
    const hosted = createFakeLLMProvider({ answers: [{ planet: 'Venus' }], provider: 'openai', model: 'gpt-4o-mini' });
    const llm = createModelRouter({ routes: [{ llm: downLocal(), region: 'eu' }, { llm: hosted, region: 'us' }], regions: ['eu'] });
    if (isFailure(llm)) throw new Error('expected a router');

    const answer = await llm.generateStructuredResult('Name one planet.', planet);
    expect(ProviderFailed.is(answer)).toBe(true);
    expect(hosted.calls).toHaveLength(0);
  });

  test('no route in the allowed regions is NoProviderConfigured', () => {
    const hosted = createFakeLLMProvider({ answers: [], provider: 'openai', model: 'gpt-4o-mini' });
    expect(NoProviderConfigured.is(createModelRouter({ routes: [{ llm: hosted, region: 'us' }], regions: ['eu'] }))).toBe(true);
    expect(NoProviderConfigured.is(createModelRouter({ routes: [] }))).toBe(true);
  });

  // A bad answer is about the request, not the provider: sending it on would shop the prompt around.
  test('a failure that is not an outage is returned without trying the next route', async () => {
    const local = createFakeLLMProvider({ answers: [{ wrong: true }], provider: 'ollama', model: 'qwen3:8b' });
    const hosted = createFakeLLMProvider({ answers: [{ planet: 'Venus' }], provider: 'openai', model: 'gpt-4o-mini' });
    const llm = createModelRouter({ routes: [{ llm: local, region: 'eu' }, { llm: hosted, region: 'us' }] });
    if (isFailure(llm)) throw new Error('expected a router');

    expect(InvalidOutput.is(await llm.generateStructuredResult('Name one planet.', planet))).toBe(true);
    expect(hosted.calls).toHaveLength(0);
  });

  test('a beforeCall that throws stops the call before any model is asked', async () => {
    const local = createFakeLLMProvider({ answers: [{ planet: 'Mars' }], provider: 'ollama', model: 'qwen3:8b' });
    const llm = createModelRouter({
      routes: [{ llm: local, region: 'eu' }],
      beforeCall: () => {
        throw new Error('over the allowance');
      },
    });
    if (isFailure(llm)) throw new Error('expected a router');

    await expect(llm.generateText('Name one planet.')).rejects.toThrow('over the allowance');
    expect(local.calls).toHaveLength(0);
  });

  test('a stream falls back when the first route is down before any text', async () => {
    const hosted = createFakeLLMProvider({ answers: ['Hello'], provider: 'openai', model: 'gpt-4o-mini' });
    const llm = createModelRouter({ routes: [{ llm: downLocal(), region: 'eu' }, { llm: hosted, region: 'us' }] });
    if (isFailure(llm)) throw new Error('expected a router');

    const chunks: unknown[] = [];
    for await (const chunk of llm.streamConversation([{ role: 'user', content: 'Hi' }])) chunks.push(chunk);
    expect(chunks.join('')).toBe('Hello');
  });
});
