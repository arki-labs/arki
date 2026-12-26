/**
 * Tools with structured output on a real local model (TEN-381).
 *
 * Why: Ollama turns a response format into a decoding grammar. A request that carried tools and the
 * format together made every model answer straight away in the schema's JSON, so an agent built on
 * `generateStructuredResult` never read or did anything through its tools. Only a real model shows
 * whether it now calls the tool: a scripted model calls whatever the test tells it to.
 *
 * Runs against the real Ollama daemon (`OLLAMA_BASE_URL`, default http://127.0.0.1:11434) and model
 * (`AI_TEST_MODEL`, default `qwen4:latest` here, a tool-calling model). A runner where nothing
 * answers (CI) skips the test, and the skip names the daemon.
 */
import { isFailure } from '@arki/failure';
import { describe, expect, it } from 'vitest';

import { z } from '@arki/contracts';

import { ProviderUnavailable } from '../failures';
import { defineAgentTool } from '../runtime/tool';
import { createLLMProvider } from './factory';
import { probeLLMProvider } from './probe';

const model = process.env['AI_TEST_MODEL'] ?? 'qwen4:latest';
const probe = await probeLLMProvider({ provider: 'ollama', model });
const ollamaUnreachable = ProviderUnavailable.is(probe) && probe.data.problem === 'unreachable';

describe.skipIf(ollamaUnreachable)('tools with structured output on a real local model (needs `ollama serve`)', () => {
  it('looks the answer up with the tool, then answers in the schema', { timeout: 300_000 }, async () => {
    // A number the model cannot know or guess: only the tool has it.
    const asked: string[] = [];
    const stockLevel = defineAgentTool({
      name: 'stock_level',
      description: 'The number of units in stock for one item, by its SKU.',
      inputSchema: z.object({ sku: z.string() }),
      execute: ({ sku }) => {
        asked.push(sku);
        return { sku, units: 7341 };
      },
    });
    const llm = createLLMProvider({ provider: 'ollama', model, deterministicSeed: 7 });

    const answer = await llm.generateStructuredResult(
      'How many units of item PMP-2 are in stock right now? Use the tool to look it up.',
      z.object({ units: z.number() }),
      { tools: [stockLevel], maxSteps: 4, systemPrompt: 'You answer from the tools you are given; you never guess a number.' },
    );

    if (isFailure(answer)) throw new Error(`no answer from Ollama model ${model}: ${answer.code}; is the daemon running?`);
    expect(asked).toEqual(['PMP-2']);
    expect(answer.value.units).toBe(7341);
  });
});
