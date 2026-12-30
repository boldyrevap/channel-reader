function matchesSignature(mime: string, bytes: Buffer): boolean {
  const header = bytes.subarray(0, 12).toString('latin1');
  switch (mime) {
    case 'image/png': return header.startsWith('\x89PNG\r\n\x1a\n');
    case 'image/jpeg': return header.startsWith('\xff\xd8\xff');
    case 'image/gif': return header.startsWith('GIF87a') || header.startsWith('GIF89a');
    case 'image/webp': return header.startsWith('RIFF') && header.slice(8) === 'WEBP';
    default: return false;
  }
}

export function decodeImage(content: string) {
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(content);
  if (!match) return null;
  const mime = match[1]!.toLowerCase();
  const encoded = match[2]!;
  if (encoded.length % 4 === 1 || (encoded.endsWith('=') && encoded.length % 4 !== 0)) return null;
  const bytes = Buffer.from(encoded, 'base64');
  return matchesSignature(mime, bytes) ? { mime, bytes } : null;
}
