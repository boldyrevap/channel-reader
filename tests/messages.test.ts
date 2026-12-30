import assert from 'node:assert/strict';
import test from 'node:test';
import { activeMessages, imageSource, remainingTime, timedMessage } from '../src/messages.ts';

test('timestamps in different time zones describe one minute of lifetime', () => {
  const message = timedMessage({
    id: 1, channel_id: 1, type: 'text', content: 'Test',
    created_at: '2026-12-30T08:59:00Z', expires_at: '2026-12-30T12:00:00+03:00',
  });
  assert.equal(message.duration, 60_000);
  const end = Date.parse('2026-12-30T09:00:00Z');
  assert.equal(message.end, end);
  assert.deepEqual(activeMessages([message], end - 1), [message]);
  assert.deepEqual(activeMessages([message], end), []);
  assert.deepEqual(activeMessages([message], end + 300_000), []);
  assert.equal(remainingTime(1), '1s left');
});

test('only inline raster image data can reach the browser decoder', () => {
  const png = 'data:image/png;base64,QQ==';
  assert.equal(imageSource(png), png);
  for (const data of ['https://example.org/a.png', 'data:image/svg+xml;base64,QQ==',
    'data:text/html;base64,QQ==', 'data:image/png;base64,<script>']) {
    assert.equal(imageSource(data), null);
  }
});
