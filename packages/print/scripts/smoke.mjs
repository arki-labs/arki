// Cross-runtime smoke test. Runs the BUILT package (dist/) under Node, Bun and Deno via
// `bun run test:runtimes`. It exercises each entry once with no network: products, page rules,
// input checks and webhook verification (crypto.subtle). The live partner tests are in src/*.spec.ts.

import { gelato } from '../dist/gelato.js';
import { printOrderStatuses } from '../dist/index.js';
import { lulu } from '../dist/lulu.js';
import { printAddressSchema } from '../dist/zod.js';

let checks = 0;
function check(condition, message) {
  if (!condition) throw new Error(`smoke check failed: ${message}`);
  checks += 1;
}

const offline = () => Promise.reject(new Error('smoke must not reach a partner'));
const luluClient = lulu({ environment: 'sandbox', clientKey: 'k', clientSecret: 'secret', contactEmail: 'b@example.com', fetch: offline });
const gelatoClient = gelato({ apiKey: 'k', webhook: { header: 'x-secret', secret: 'shh' }, fetch: offline });

check(printOrderStatuses.length === 6, 'six shared statuses');
check(luluClient.listProducts().length === 6 && gelatoClient.listProducts().length === 6, 'six products per partner');

const rules = await luluClient.pageRules(luluClient.findProduct({ size: 'square', binding: 'hardcover' }));
check(rules.min === 24 && rules.multiple === 2, 'lulu hardcover page rules');

check(!printAddressSchema.safeParse({ country: 'Romania' }).success, 'address schema refuses a bad address');

const body = '{"topic":"PRINT_JOB_STATUS_CHANGED"}';
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
const hex = [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
check((await luluClient.verifyWebhook({ headers: new Headers({ 'Lulu-HMAC-SHA256': hex }), body })) === true, 'lulu signature');
check((await gelatoClient.verifyWebhook({ headers: new Headers({ 'x-secret': 'shh' }), body })) === true, 'gelato secret header');

process.stdout.write(`${checks} smoke checks passed\n`);
