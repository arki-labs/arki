import { expectTypeOf } from 'vitest';

import type { IdGenerationFailure, IdOf, z } from '@arki/contracts';
import type { Failure } from '@arki/failure';

import type { authRequestId } from '../id-declarations.js';
import type { AuthRequestId, SessionId } from '../ids.js';
import type { authRequestIdSchema } from '../zod.js';
import type { AuthEvents } from './types.js';
import { requestIdOf } from './events.js';

expectTypeOf<AuthRequestId>().toEqualTypeOf<IdOf<typeof authRequestId>>();
expectTypeOf(requestIdOf).returns.toEqualTypeOf<AuthRequestId | IdGenerationFailure>();
expectTypeOf<
  Parameters<NonNullable<AuthEvents<unknown, unknown>['signIn']>>[0]['requestId']
>().toEqualTypeOf<AuthRequestId>();
expectTypeOf<string>().not.toExtend<AuthRequestId>();
expectTypeOf<SessionId>().not.toExtend<AuthRequestId>();

expectTypeOf<z.output<typeof authRequestIdSchema>>().toEqualTypeOf<AuthRequestId>();

// The delete hooks get the engine's ids as plain strings: each app's workspace tables choose the prefixes.
expectTypeOf<Parameters<NonNullable<AuthEvents<unknown, unknown>['beforeWorkspaceDelete']>>[0]>().toEqualTypeOf<{
  readonly organizationId: string;
}>();
expectTypeOf<Parameters<NonNullable<AuthEvents<unknown, unknown>['beforeTeamDelete']>>[0]>().toEqualTypeOf<{
  readonly organizationId: string;
  readonly teamId: string;
}>();

// The invitation hooks get the engine's ids as plain strings, and refuse by returning any failure.
expectTypeOf<Parameters<NonNullable<AuthEvents<unknown, unknown>['beforeInvitationCreate']>>[0]>().toEqualTypeOf<{
  readonly organizationId: string;
  readonly email: string;
  readonly inviterId: string;
}>();
expectTypeOf<Parameters<NonNullable<AuthEvents<unknown, unknown>['beforeInvitationAccept']>>[0]>().toEqualTypeOf<{
  readonly organizationId: string;
  readonly invitationId: string;
  readonly userId: string;
}>();
expectTypeOf<ReturnType<NonNullable<AuthEvents<unknown, unknown>['beforeInvitationAccept']>>>().toEqualTypeOf<
  void | Failure | Promise<void | Failure>
>();
