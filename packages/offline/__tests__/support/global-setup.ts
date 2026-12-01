import type { TestProject } from 'vitest/node';

import { startRpcServer, unusedUrl } from './rpc-server.ts';

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- module augmentation can only merge into an interface
  export interface ProvidedContext {
    /** The real oRPC test server. */
    rpcUrl: string;
    /** The same server where it answers 200 with a broken JSON body instead of an RPC response. */
    notRpcUrl: string;
    /** A URL nothing listens on. */
    deadRpcUrl: string;
  }
}

/** Starts the real oRPC server once for the browser tests and stops it afterwards. */
export default async function setup(project: TestProject) {
  const server = await startRpcServer();
  project.provide('rpcUrl', server.url);
  project.provide('notRpcUrl', server.notRpcUrl);
  project.provide('deadRpcUrl', await unusedUrl());
  return server.close;
}
