import type { ClientLink } from '@orpc/client';

import { QueueTransportUnavailable } from '../mutations/failures.js';
import type { AnyRpcClient } from '../mutations/queue.js';

/**
 * What the offline queue hands the link with each replayed call. The link's `headers` callback writes them
 * back as the `Idempotency-Key` and `Offline-Actor` HTTP headers that the server's `idempotency` middleware reads.
 */
export type QueueCallContext = {
  readonly idempotencyKey?: string;
  readonly offlineActor?: string;
};

/**
 * The offline queue's `rpc` over an oRPC link (`RPCLink`, or any `ClientLink`). It calls the procedure at
 * the queued path with the queue's headers in the call's context. A request that never reaches a server
 * (fetch rejects with a `TypeError`: offline, DNS, connection refused) comes back as
 * `QueueTransportUnavailable`, which the queue retries with the same idempotency key. Any other error is
 * thrown as is, so the queue reads its HTTP status (4xx parks it, 401 waits for sign-in, 5xx retries).
 *
 * @example
 * const link = new RPCLink<QueueCallContext>({
 *   url: '/api/orpc',
 *   headers: ({ context }) => ({
 *     ...(context.idempotencyKey ? { 'Idempotency-Key': context.idempotencyKey } : {}),
 *     ...(context.offlineActor ? { 'Offline-Actor': context.offlineActor } : {}),
 *   }),
 * });
 * createOfflineMutationQueue({ rpc: queueRpcClient(link), actorId });
 */
export function queueRpcClient(link: ClientLink<QueueCallContext>): AnyRpcClient {
  return {
    async call(path, input, headers) {
      const idempotencyKey = headers?.['Idempotency-Key'];
      const offlineActor = headers?.['Offline-Actor'];
      const context: QueueCallContext = {
        ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
        ...(offlineActor === undefined ? {} : { offlineActor }),
      };
      try {
        return await link.call(path, input, { context });
      } catch (error) {
        if (error instanceof TypeError) return QueueTransportUnavailable({ cause: error });
        throw error;
      }
    },
  };
}
