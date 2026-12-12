import { infra } from '@arki/dot';

/** Background jobs waiting to run, such as an email to send later. A stand-in that keeps them in memory. */
export const jobQueue = infra({
  name: 'job-queue',
  provides: {
    jobs: () => {
      const waiting: (() => Promise<void>)[] = [];
      return {
        add: (job: () => Promise<void>) => {
          waiting.push(job);
        },
        /** Runs the oldest waiting job; false when none is waiting. */
        runNext: async () => {
          const job = waiting.shift();
          if (job === undefined) return false;
          await job();
          return true;
        },
      };
    },
  },
});
