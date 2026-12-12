import { entrypoint } from '@arki/dot';

import { api } from './api';

/** The website: serves the pages, and passes every `/api` request to the API. */
export const website = entrypoint({
  name: 'website',
  needs: { api: api.provides.api },
  provides: {
    fetch:
      ({ api }) =>
      (request: Request) =>
        new URL(request.url).pathname.startsWith('/api/')
          ? api.handle(request)
          : Promise.resolve(new Response('<h1>The shop</h1>', { headers: { 'content-type': 'text/html' } })),
  },
});
