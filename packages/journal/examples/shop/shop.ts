import { z } from 'zod';

import { initJournal } from '@arki/journal';

import { journalStore } from './tables';

/** The shop's journal, made once. Every event, entity and command below is made from it. */
export const shop = initJournal({
  tables: journalStore,
  // Who caused a change. Every event keeps it.
  meta: z.object({ actorId: z.string() }),
});
