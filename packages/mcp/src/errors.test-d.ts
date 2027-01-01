import { expectTypeOf } from 'vitest';

import type { McpErrorCode } from './index.js';
import { MCP_ERROR_CODES, McpTypeError } from './index.js';

type RegistryValue = (typeof MCP_ERROR_CODES)[keyof typeof MCP_ERROR_CODES];

// The code type is exactly the union of the registry's literal values.
expectTypeOf<McpErrorCode>().toEqualTypeOf<RegistryValue>();
expectTypeOf<McpErrorCode>().not.toEqualTypeOf<string>();
expectTypeOf(MCP_ERROR_CODES.lazyRouter).toEqualTypeOf<'ARKI_MCP_E006'>();

// The coded error carries that code type and stays a TypeError.
expectTypeOf<McpTypeError['code']>().toEqualTypeOf<McpErrorCode>();
expectTypeOf<McpTypeError>().toExtend<TypeError>();

// The constructor takes only registry codes.
// @ts-expect-error -- not a code of @arki/mcp
expectTypeOf(new McpTypeError('ARKI_MCP_E999', 'm', 'r')).toBeObject();
