/** runtime/state.ts credential-service seam: ctx.get('credentials') first, then ctx.credentials, else null. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialsOf } from '../../src/host/runtime/state.ts';

const svc = { modifyRecord: async () => undefined, readRecord: async () => undefined, deleteRecord: async () => undefined };

test('credentialsOf reads ctx.get("credentials") first and falls back to ctx.credentials', () => {
  assert.equal(credentialsOf(null), null);
  assert.equal(credentialsOf({}), null);
  assert.equal(credentialsOf({ get: () => svc }), svc, 'ctx.get wins');
  assert.equal(credentialsOf({ get: () => null, credentials: svc }), svc, 'falls back to the property');
  assert.equal(credentialsOf({ get: () => null, credentials: { readRecord: async () => undefined } }), null, 'needs modifyRecord');
  assert.equal(
    credentialsOf({
      get: () => {
        throw new Error('boom');
      },
      credentials: svc,
    }),
    svc,
    'throwing ctx.get is tolerated'
  );
});
