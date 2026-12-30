import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from 'pg';
import { channelsSql, messagesSql } from '../server/queries.ts';

test('channel summaries agree with the original seed for all three users', async () => {
  assert.ok(process.env.DATABASE_URL || process.env.PGDATABASE, 'Select the test database');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows } = await db.query<{ id: number; expires_at: Date; remaining: number }>(
      'SELECT id, expires_at, extract(epoch FROM expires_at - now())::float8 AS remaining FROM messages'
    );
    const active = new Map(rows.filter(row => row.remaining > 0)
      .map(row => [row.id, row.expires_at.getTime()]));
    const ordered = [[1, 2, 3, 4], [6, 7, 8, 9], [12, 11, 10], [], []];
    const expected = ordered.map(ids => ids.filter(id => active.has(id)));
    assert.ok(active.has(1) && active.has(10), 'Reload seed.sql in the test database');
    assert.ok(!active.has(5) && !active.has(13) && !active.has(14));
    for (const [i, ids] of expected.entries()) {
      const result = await db.query(messagesSql, [i + 1]);
      assert.deepEqual(result.rows.map(row => row.id), ids);
      for (const row of result.rows) {
        if (row.type === 'image') assert.equal(row.content, null);
        else assert.equal(typeof row.content, 'string');
      }
    }
    const reads = [[1, 5, 6, 10, 13], [1, 2, 7, 10, 14], [1, 2, 7]];
    for (const [i, read] of reads.entries()) {
      const result = await db.query(channelsSql, [i + 1]);
      assert.deepEqual(result.rows.map(row => row.name),
        ['General', 'Announcements', 'Design', 'Support', 'Random']);
      for (const [index, ids] of expected.entries()) {
        const { latest } = result.rows[index];
        if (latest?.type === 'image') assert.equal(latest.content, null);
        if (ids.length) assert.equal(latest.id, ids.at(-1));
        else assert.equal(latest, null);
      }
      if (active.has(4)) {
        const fresh = [[3, 3, 2, 0, 0], [2, 3, 2, 0, 0], [2, 3, 3, 0, 0]];
        assert.deepEqual(result.rows.map(row => row.unread_count), fresh[i]);
      }
      const unread = expected.map(ids => ids.filter(id => !read.includes(id)));
      assert.deepEqual(result.rows.map(row => row.unread_count), unread.map(ids => ids.length));
      assert.deepEqual(
        result.rows.map(row => row.next_unread_expiry?.getTime() ?? null),
        unread.map(ids => ids.length ? Math.min(...ids.map(id => active.get(id)!)) : null),
      );
    }
  } finally {
    await db.end();
  }
});
