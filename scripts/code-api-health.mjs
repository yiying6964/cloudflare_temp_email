import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

let verified = false;
for (let attempt = 1; attempt <= 24; attempt++) {
  let response;
  try { response = await fetch('https://codes.aisz.mom/health', { signal: AbortSignal.timeout(10000) }); }
  catch { /* New custom domains can need time for DNS and TLS propagation. */ }
  if (response && response.status < 500) {
    assert.equal(response.status, 401, 'Unauthenticated requests must be rejected');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    verified = true;
    break;
  }
  if (attempt < 24) await setTimeout(5000);
}
assert.ok(verified, 'Code API DNS/routing did not become ready within the bounded wait');
console.log('Code API reachable; unauthenticated access rejected');
