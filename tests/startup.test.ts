import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';

test('a busy port fails startup without a misleading success message', async t => {
  const occupied = createServer().listen(0, '127.0.0.1');
  t.after(() => { occupied.close(); });
  await once(occupied, 'listening');
  const address = occupied.address();
  assert.ok(address && typeof address !== 'string');
  const result = spawnSync(process.execPath, ['server/index.ts'], {
    env: { ...process.env, PGDATABASE: 'unused', PORT: String(address.port) },
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /EADDRINUSE/);
  assert.doesNotMatch(result.stdout, /Listening/);
});
