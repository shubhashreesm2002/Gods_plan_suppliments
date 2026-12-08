import assert from 'node:assert/strict';
import { test } from 'node:test';
import { db, save, StoreConflict, withRemote } from '../db.js';

test('a read of an uninitialized store does not write seed data', async () => {
  const adapter = { getData: async () => null, setData: () => assert.fail('unexpected write') };
  const response = await withRemote(adapter, () => ({ statusCode: 200, count: db().products.length }));
  assert.ok(response.count > 0);
});

test('overlapping writes use separate snapshots and reject a stale write', async () => {
  let snapshot = { data: { orders: [] }, etag: 'original' };
  const adapter = {
    getData: async () => structuredClone(snapshot),
    setData: async (data, etag) => {
      if (etag !== snapshot.etag) return { modified: false };
      snapshot = { data: structuredClone(data), etag: 'updated' };
      return { modified: true };
    },
  };
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const first = withRemote(adapter, async () => {
    db().orders.push('first');
    save();
    started.resolve();
    await resume.promise;
    assert.deepEqual(db().orders, ['first']);
    return { statusCode: 201 };
  });
  await started.promise;
  await withRemote(adapter, () => {
    assert.deepEqual(db().orders, []);
    db().orders.push('second');
    save();
    return { statusCode: 201 };
  });
  resume.resolve();
  await assert.rejects(first, StoreConflict);
  assert.deepEqual(snapshot.data.orders, ['second']);
});
