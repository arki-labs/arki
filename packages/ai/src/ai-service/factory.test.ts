import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, expect, test, vi } from 'vitest';

import { z } from '@arki/contracts';
import { orThrow } from '@arki/failure';

import { Cancelled } from '../failures';
import { defineAgentTool } from '../runtime/tool';
import { adaptLanguageModel, createLLMProvider, DEFAULT_ANTHROPIC_MODEL, resolveLlmModel } from './factory';

afterEach(() => {
  vi.restoreAllMocks();
});
const schema = z.object({ summary: z.string() });

test('native Ollama uses /api/chat and constrained schema decoding', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    expect(input instanceof Request ? input.url : input.toString()).toBe('http://localhost:11434/api/chat');
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '');
    expect(body.format.properties.summary.type).toBe('string');
    expect(init?.signal).toBeDefined();
    return Response.json(
      {
        model: 'test',
        created_at: new Date().toISOString(),
        message: { role: 'assistant', content: '{"summary":"source"}' },
        done: true,
        done_reason: 'stop',
        prompt_eval_count: 4,
        eval_count: 4,
      },
      { headers: { 'Content-Type': 'application/json' } },
    );
  });
  const provider = createLLMProvider({
    provider: 'ollama',
    model: 'test',
    baseURL: 'http://localhost:11434/v1',
    maxRetries: 0,
  });
  expect(await provider.generateStructuredResult('input', schema, { signal: new AbortController().signal })).toMatchObject({
    value: { summary: 'source' },
  });
  expect(fetch).toHaveBeenCalledOnce();
});

test('native Ollama sends think and the context window when asked, and other providers refuse them', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '');
    // A thinking model told not to think answers at once; num_ctx stops the daemon from cutting a long prompt.
    expect(body.think).toBe(false);
    expect(body.options.num_ctx).toBe(16_384);
    return Response.json(
      { model: 'test', created_at: new Date().toISOString(), message: { role: 'assistant', content: '{"summary":"source"}' }, done: true, done_reason: 'stop', prompt_eval_count: 4, eval_count: 4 },
      { headers: { 'Content-Type': 'application/json' } },
    );
  });
  const provider = createLLMProvider({ provider: 'ollama', model: 'test', maxRetries: 0, think: false, contextLength: 16_384 });
  expect(await provider.generateStructuredResult('input', schema)).toMatchObject({ value: { summary: 'source' } });
  expect(fetch).toHaveBeenCalledOnce();
  expect(() => createLLMProvider({ provider: 'openai', model: 'gpt-4o-mini', think: false })).toThrow(/Ollama settings/);
});

test('explicit OpenAI-compatible endpoint uses chat completions and token limit', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    expect(input instanceof Request ? input.url : input.toString()).toBe('https://compatible.test/v1/chat/completions');
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '');
    expect(body.response_format.type).toBe('json_schema');
    expect(body.max_tokens).toBe(4000);
    return Response.json(
      {
        id: 'test',
        object: 'chat.completion',
        created: 1,
        model: 'test',
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '{"summary":"source"}' } }],
        usage: { prompt_tokens: 4, completion_tokens: 4, total_tokens: 8 },
      },
      { headers: { 'Content-Type': 'application/json' } },
    );
  });
  const provider = createLLMProvider({
    provider: 'openai',
    model: 'test',
    baseURL: 'https://compatible.test/v1',
    maxRetries: 0,
  });
  expect(await provider.generateStructuredResult('input', schema, { maxTokens: 4000 })).toMatchObject({ value: { summary: 'source' } });
});

test('native Ollama passes caller cancellation to the HTTP transport', async () => {
  const controller = new AbortController();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
    controller.abort();
    expect(init?.signal?.aborted).toBe(true);
    init?.signal?.throwIfAborted();
    throw new Error('Expected cancellation');
  });
  const provider = createLLMProvider({
    provider: 'ollama',
    model: 'test',
    baseURL: 'http://localhost:11434/v1',
    maxRetries: 0,
  });
  const result = await provider.generateStructuredResult('input', schema, { signal: controller.signal });
  expect(Cancelled.is(result)).toBe(true);
});

for (const mode of ['prompt', 'messages'] as const)
  test(`${mode} structured output applies schema transforms exactly once`, async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(
        {
          id: 'test',
          object: 'chat.completion',
          created: 1,
          model: 'test',
          choices: [
            {
              index: 0,
              finish_reason: 'stop',
              message: { role: 'assistant', content: '{"summary":"source","count":"4"}' },
            },
          ],
          usage: { prompt_tokens: 4, completion_tokens: 4, total_tokens: 8 },
        },
        { headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const transformed = z.object({
      summary: z.string().transform(value => `${value}!`),
      count: z.string().transform(Number),
    });
    const provider = createLLMProvider({
      provider: 'openai',
      model: 'test',
      baseURL: 'https://compatible.test/v1',
      maxRetries: 0,
    });
    const output =
      mode === 'prompt'
        ? orThrow(await provider.generateStructuredResult('input', transformed)).value
        : await provider.generateStructuredDataFromMessages([{ role: 'user', content: 'input' }], transformed);
    expect(output).toEqual({ summary: 'source!', count: 4 });
  });

test('anthropic defaults to claude-sonnet-5-5 and LLM_MODEL-style override wins', () => {
  expect(resolveLlmModel({ provider: 'anthropic' })).toBe('claude-sonnet-5-5');
  expect(DEFAULT_ANTHROPIC_MODEL).toBe('claude-sonnet-5-5');
  expect(resolveLlmModel({ provider: 'anthropic', model: 'claude-opus-x' })).toBe('claude-opus-x');
});

test('a structured call with tools lets the model look things up first and reports the usage of every step', async () => {
  // WHY: an agent that answers from looked-up facts must be billed for the lookups too. If the
  // tools were dropped, or the usage covered only the last step, its cost cap would be wrong.
  const usage = {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 20, text: 20, reasoning: 0 },
  };
  const steps = [
    {
      content: [{ type: 'tool-call' as const, toolCallId: 'call-1', toolName: 'lookupCity', input: '{"city":"Cluj"}' }],
      finishReason: { unified: 'tool-calls' as const, raw: 'tool_use' },
    },
    {
      content: [{ type: 'text' as const, text: '{"summary":"Cluj has 400000 people"}' }],
      finishReason: { unified: 'stop' as const, raw: 'end_turn' },
    },
  ];
  let step = 0;
  const model = new MockLanguageModelV4({
    doGenerate: () => {
      const next = steps[step];
      step += 1;
      if (!next) throw new Error('the model was called more often than the test scripted');
      return Promise.resolve({ ...next, usage, warnings: [] });
    },
  });
  const lookups: string[] = [];
  const lookupCity = defineAgentTool({
    name: 'lookupCity',
    description: 'Population of a city',
    inputSchema: z.object({ city: z.string() }),
    execute: ({ city }) => {
      lookups.push(city);
      return { population: 400_000 };
    },
  });
  const provider = adaptLanguageModel(model, {
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    temperature: 0,
    maxRetries: 0,
    deterministicSeed: undefined,
  });

  const answer = await provider.generateStructuredResult('How big is Cluj?', schema, { tools: [lookupCity], maxSteps: 3 });

  expect(lookups).toEqual(['Cluj']);
  expect(answer).toEqual({
    value: { summary: 'Cluj has 400000 people' },
    usage: { inputTokens: 200, outputTokens: 40 },
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
  });
});

test('a structured call with tools sends no response format while tools run, then writes the answer bound to the schema', async () => {
  // WHY (TEN-381): Ollama turns a response format into a decoding grammar, so a request that carries
  // both tools and a format never calls a tool. The tool steps must go without the format; a model
  // that then answers in prose gets one more call, bound to the schema, where no tool runs.
  const usage = {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 20, text: 20, reasoning: 0 },
  };
  const steps = [
    {
      content: [{ type: 'tool-call' as const, toolCallId: 'call-1', toolName: 'lookupCity', input: '{"city":"Cluj"}' }],
      finishReason: { unified: 'tool-calls' as const, raw: 'tool_calls' },
    },
    { content: [{ type: 'text' as const, text: 'Cluj has about 400000 people.' }], finishReason: { unified: 'stop' as const, raw: 'stop' } },
    { content: [{ type: 'text' as const, text: '{"summary":"Cluj has 400000 people"}' }], finishReason: { unified: 'stop' as const, raw: 'stop' } },
  ];
  const requests: { format: string | undefined; tools: number; toolChoice: string | undefined }[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: options => {
      requests.push({ format: options.responseFormat?.type, tools: options.tools?.length ?? 0, toolChoice: options.toolChoice?.type });
      const next = steps[requests.length - 1];
      if (!next) throw new Error('the model was called more often than the test scripted');
      return Promise.resolve({ ...next, usage, warnings: [] });
    },
  });
  const lookupCity = defineAgentTool({
    name: 'lookupCity',
    description: 'Population of a city',
    inputSchema: z.object({ city: z.string() }),
    execute: () => ({ population: 400_000 }),
  });
  const provider = adaptLanguageModel(model, { provider: 'ollama', model: 'qwen4:latest', temperature: 0, maxRetries: 0, deterministicSeed: undefined });

  const answer = await provider.generateStructuredResult('How big is Cluj?', schema, { tools: [lookupCity], maxSteps: 3 });

  expect(requests).toEqual([
    { format: undefined, tools: 1, toolChoice: 'auto' },
    { format: undefined, tools: 1, toolChoice: 'auto' },
    { format: 'json', tools: 1, toolChoice: 'none' },
  ]);
  expect(answer).toEqual({ value: { summary: 'Cluj has 400000 people' }, usage: { inputTokens: 300, outputTokens: 60 }, provider: 'ollama', model: 'qwen4:latest' });
});
