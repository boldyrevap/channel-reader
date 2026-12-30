import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { Client } from 'pg';
import { createApp } from '../server/app.ts';

function revalidate(url: string, tag: string) {
  return fetch(url, { headers: { 'If-None-Match': tag, 'Cache-Control': 'max-age=0' } });
}

for (const [name, path, other] of [
  ['viewer summaries', '?userId=1', '?userId=3'],
  ['channel feeds', '/3/messages', '/2/messages'],
] as const) {
  test(`ETags revalidate unchanged ${name} and distinguish different data`, async t => {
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
    const base = `http://127.0.0.1:${address.port}/api/channels`;

    const first = await fetch(base + path);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'private, no-cache');
    const tag = first.headers.get('etag');
    assert.ok(tag);
    const body = await first.text();
    assert.match(body, /data:image\/png;base64,/);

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
