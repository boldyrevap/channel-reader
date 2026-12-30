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
    const { rows } = await db.query('SELECT id FROM messages WHERE expires_at > now()');
    const active = new Set(rows.map(row => row.id));
    const ordered = [[1, 2, 3, 4], [6, 7, 8, 9], [12, 11, 10], [], []];
    const expected = ordered.map(ids => ids.filter(id => active.has(id)));
    assert.ok(active.has(1) && active.has(10), 'Reload seed.sql in the test database');
    assert.ok(!active.has(5) && !active.has(13) && !active.has(14));
    for (const [i, ids] of expected.entries()) {
      const result = await db.query(messagesSql, [i + 1]);
      assert.deepEqual(result.rows.map(row => row.id), ids);
    }
    const reads = [[1, 5, 6, 10, 13], [1, 2, 7, 10, 14], [1, 2, 7]];
    for (const [i, read] of reads.entries()) {
      const result = await db.query(channelsSql, [i + 1]);
      assert.deepEqual(result.rows.map(row => row.name),
        ['General', 'Announcements', 'Design', 'Support', 'Random']);
      assert.deepEqual(result.rows.map(row => row.latest?.id), expected.map(ids => ids.at(-1)));
      assert.deepEqual(result.rows.map(row => row.unread_count),
        expected.map(ids => ids.filter(id => !read.includes(id)).length));
    }
  } finally {
    await db.end();
  }
});
