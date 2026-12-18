import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmartMondayClient, invalidateMondayReadCache } from '../src/services/mondayClient.ts';

test('mondayClient deduplicates simultaneous identical read queries and caches for TTL', async () => {
  invalidateMondayReadCache();
  let apiCalls = 0;

  const rawMonday = {
    async api(query: string) {
      apiCalls++;
      await new Promise((r) => setTimeout(r, 20));
      return { data: { query, callNum: apiCalls } };
    },
    get: async () => ({ data: 'ok' }),
  };

  const client = createSmartMondayClient(rawMonday);

  // 3 parallel identical reads -> 1 single underlying API call
  const [r1, r2, r3] = await Promise.all([
    client.api('query { boards(ids: [1976599627]) { id name } }'),
    client.api('query { boards(ids: [1976599627]) { id name } }'),
    client.api('query { boards(ids: [1976599627]) { id name } }'),
  ]);
  assert.equal(apiCalls, 1);
  assert.equal(r1.data.callNum, 1);
  assert.equal(r2.data.callNum, 1);
  assert.equal(r3.data.callNum, 1);

  // Subsequent read hits cache
  const r4 = await client.api('query { boards(ids: [1976599627]) { id name } }');
  assert.equal(apiCalls, 1);
  assert.equal(r4.data.callNum, 1);

  // Mutation immediately invalidates read cache
  await client.api('mutation { create_update(item_id: 1, body: "test") { id } }');
  assert.equal(apiCalls, 2);

  const r5 = await client.api('query { boards(ids: [1976599627]) { id name } }');
  assert.equal(apiCalls, 3);
  assert.equal(r5.data.callNum, 3);
});

test('mondayClient NEVER caches identity query { me { ... } } or GraphQL errors', async () => {
  invalidateMondayReadCache();
  let calls = 0;

  const rawMonday = {
    async api(query: string) {
      calls++;
      if (query.includes('fail_board')) {
        return { errors: [{ message: 'Invalid column' }] };
      }
      return { data: { me: { id: String(calls) } } };
    },
  };

  const client = createSmartMondayClient(rawMonday);

  const m1 = await client.api('query { me { id name email kind } }');
  const m2 = await client.api('query { me { id name email kind } }');
  assert.equal(m1.data.me.id, '1');
  assert.equal(m2.data.me.id, '2');

  await client.api('query { boards(ids: [1]) { fail_board } }');
  await client.api('query { boards(ids: [1]) { fail_board } }');
  assert.equal(calls, 4);
});

test('mondayClient automatically retries transient COMPLEXITY_BUDGET_EXHAUSTED errors', async () => {
  invalidateMondayReadCache();
  let attempts = 0;

  const rawMonday = {
    async api() {
      attempts++;
      if (attempts === 1) {
        return { errors: [{ message: 'Complexity budget exhausted', extensions: { code: 'COMPLEXITY_BUDGET_EXHAUSTED' } }] };
      }
      return { data: { ok: true } };
    },
  };

  const client = createSmartMondayClient(rawMonday);
  const res = await client.api('query { users(kind: non_guests) { id name } }');
  assert.equal(attempts, 2);
  assert.equal(res.data.ok, true);
});

test('mondayClient automatically recovers from transient Failed to fetch network micro-cuts', async () => {
  invalidateMondayReadCache();
  let attempts = 0;

  const rawMonday = {
    async api() {
      attempts++;
      if (attempts === 1) {
        throw new TypeError('Failed to fetch');
      }
      return { data: { recovered: true } };
    },
  };

  const client = createSmartMondayClient(rawMonday);
  const res = await client.api('query { boards(ids: [5108553085]) { id } }');
  assert.equal(attempts, 2);
  assert.equal(res.data.recovered, true);
});
