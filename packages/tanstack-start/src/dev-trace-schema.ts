/**
 * The schemas the browser reads `GET /__arki/trace` with. The types they
 * output are written once in `dev-report.ts`; `dev-trace-schema.test-d.ts`
 * locks the two together. Kept out of `dev-report.ts` so no public `.d.ts`
 * reaches a Zod type (`TYPES_E001`).
 */
import { z } from 'zod';

export const devTraceRecordSchema = z.object({
  time: z.number(),
  level: z.number(),
  levelName: z.string(),
  category: z.string(),
  message: z.string(),
  traceId: z.string().optional(),
  line: z.string(),
}).readonly();

export const devTraceRequestSchema = z.object({
  requestId: z.string(),
  method: z.string().optional(),
  path: z.string().optional(),
  startedAt: z.number(),
  status: z.number().optional(),
  level: z.number(),
  dropped: z.number(),
  records: z.array(devTraceRecordSchema).readonly(),
}).readonly();

/** The answer of `GET /__arki/trace`: newest request first. */
export const devTraceListSchema = z.object({ requests: z.array(devTraceRequestSchema).readonly() }).readonly();
