/**
 * The runtime schemas of the capabilities. Internal: the capabilities parse with them, and `@arki/ai/zod`
 * offers them to callers (request bodies, stored documents). Each capability module declares the TS type
 * as the source, so its public types carry no Zod; `../zod.test.ts` locks each schema to its type.
 */
import { z } from 'zod';

/** `AskQuestion` (`./ask`). */
export const askQuestionSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  at: z.number().finite().nonnegative(),
  sourceHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  history: z
    .array(z.object({ question: z.string().max(2000), answer: z.string().max(8000) }))
    .max(6)
    .default([]),
});
