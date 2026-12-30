import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeImage } from '../server/image.ts';

test('supported raster signatures produce the declared MIME type and original bytes', () => {
  for (const [mime, hex] of [
    ['image/png', '89504e470d0a1a0a'],
    ['image/jpeg', 'ffd8ffe0'],
    ['image/gif', '474946383961'],
    ['image/webp', '524946460000000057454250'],
  ] as const) {
    const bytes = Buffer.from(hex, 'hex');
    assert.deepEqual(decodeImage(`data:${mime};base64,${bytes.toString('base64')}`), { mime, bytes });
  }
});

test('rejects external URLs, active formats, invalid Base64 and mismatched signatures', () => {
  for (const input of [
    'https://example.org/a.png', 'data:image/svg+xml;base64,PHN2Zy8+',
    'data:text/html;base64,QQ==', 'data:image/png;base64,PHNjcmlwdD4=',
    'data:image/png;base64,iVBORw0KGgo=!', 'data:image/jpeg;base64,iVBORw0KGgo=',
  ]) assert.equal(decodeImage(input), null);
});
