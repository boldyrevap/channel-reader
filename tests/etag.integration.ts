import assert from 'node:assert/strict';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { Client } from 'pg';
import { createApp } from '../server/app.ts';

async function startApi(t: TestContext) {
  assert.ok(process.env.DATABASE_URL || process.env.PGDATABASE, 'Select the test database');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  t.after(() => db.end());
  // Keep the seed stable even if a message expires between HTTP requests.
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const server = createApp(db).listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}/api`;
}

function revalidate(url: string, tag: string) {
  return fetch(url, { headers: { 'If-None-Match': tag, 'Cache-Control': 'max-age=0' } });
}

for (const [name, path, other] of [
  ['viewer summaries', '?userId=1', '?userId=3'],
  ['channel feeds', '/3/messages', '/2/messages'],
] as const) {
  test(`ETags revalidate unchanged ${name} and distinguish different data`, async t => {
    const base = await startApi(t) + '/channels';
    const first = await fetch(base + path);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'private, no-cache');
    const tag = first.headers.get('etag');
    assert.ok(tag);
    const body = await first.text();
    assert.doesNotMatch(body, /base64,/);

    const sentAt = Date.now();
    const same = await revalidate(base + path, tag);
    assert.equal(same.status, 304);
    assert.equal(same.headers.get('etag'), tag);
    assert.equal(same.headers.get('cache-control'), 'private, no-cache');
    assert.ok(Number(same.headers.get('x-server-time')) >= sentAt);
    assert.equal(await same.text(), '');

    const changed = await revalidate(base + other, tag);
    assert.equal(changed.status, 200);
    assert.ok(changed.headers.has('etag'));
    assert.notEqual(changed.headers.get('etag'), tag);
    assert.notEqual(await changed.text(), body);

    const invalid = await revalidate(base + '?userId=0', tag);
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get('cache-control'), 'no-store');
  });
}

test('image endpoint serves binary PNG, revalidates it and rejects unusable IDs', async t => {
  const base = await startApi(t);
  const image = (id: number) => `${base}/messages/${id}/image`;
  const first = await fetch(image(10));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'image/png');
  assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(first.headers.get('cache-control'), 'private, no-cache');
  const bytes = Buffer.from(await first.arrayBuffer());
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16), 160);
  assert.equal(bytes.readUInt32BE(20), 90);
  const tag = first.headers.get('etag');
  assert.ok(tag);
  const same = await revalidate(image(10), tag);
  assert.equal(same.status, 304);
  assert.equal(await same.text(), '');

  for (const [id, status] of [[0, 400], [11, 422], [12, 404], [999, 404]] as const) {
    const rejected = await revalidate(image(id), tag);
    assert.equal(rejected.status, status);
    assert.equal(rejected.headers.get('cache-control'), 'no-store');
  }
});
