import { library } from '@arki/eslint-config/library';
import failure from '@arki/failure/eslint';

// Every entry is portable: `fetch`, `crypto.subtle` and `TextEncoder` only.
export default [...library(), failure.configs.recommended];
