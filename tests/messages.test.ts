import assert from 'node:assert/strict';
import test from 'node:test';
import { isActive, imageSource, remainingTime } from '../src/messages.ts';

test('expiry is exclusive, including on resume after a long sleep', () => {
  const message = { expires_at: '2026-12-30T12:00:00+03:00' };
  const end = Date.parse('2026-12-30T09:00:00Z');
  assert.ok(isActive(message, end - 1));
  assert.ok(!isActive(message, end));
  assert.ok(!isActive(message, end + 300_000));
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
