import { entrypoint } from '@arki/dot';

import { jobQueue } from '../infra/job-queue';

let timer: ReturnType<typeof setInterval> | undefined;

/** Runs the background jobs: once a second, the oldest waiting job. */
export const jobRunner = entrypoint({
  name: 'job-runner',
  needs: { jobs: jobQueue.provides.jobs },
  start: ({ jobs }) => {
    timer = setInterval(() => void jobs.runNext(), 1000);
  },
  stop: () => {
    clearInterval(timer);
  },
});
