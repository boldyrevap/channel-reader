import express, { type ErrorRequestHandler, type Response } from 'express';
import type { Pool } from 'pg';
import { decodeImage } from './image.ts';
import { channelsSql, imageSql, messagesSql } from './queries.ts';

function parseId(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) return null;
  const id = Number(value);
  return id <= 2147483647 ? id : null;
}

function cacheable(res: Response) {
  // Keep the server clock outside the body so it never changes the ETag.
  res.set('Cache-Control', 'private, no-cache');
  return res.set('X-Server-Time', String(Date.now()));
}

const unavailableCodes = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ENOENT', 'ETIMEDOUT', 'ENOTFOUND',
  '53300', '57014', '57P01', '57P02', '57P03',
]);

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status === 400) return res.status(400).json({ error: 'Invalid request' });
  console.error('Request failed', error.message);
  if (unavailableCodes.has(error.code) || error.code?.startsWith('08')) {
    return res.status(503).json({ error: 'Messages are temporarily unavailable' });
  }
  res.status(500).json({ error: 'Unexpected server error' });
};

export function createApp(db: Pick<Pool, 'query'>) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/channels', async (req, res) => {
    const userId = parseId(req.query.userId);
    if (!userId) return res.status(400).json({ error: 'Invalid user ID' });
    const result = await db.query(channelsSql, [userId]);
    cacheable(res).json(result.rows);
  });

  app.get('/api/channels/:channelId/messages', async (req, res) => {
    const channelId = parseId(req.params.channelId);
    if (!channelId) return res.status(400).json({ error: 'Invalid channel ID' });
    const result = await db.query(messagesSql, [channelId]);
    cacheable(res).json(result.rows);
  });

  app.get('/api/messages/:messageId/image', async (req, res) => {
    const id = parseId(req.params.messageId);
    if (!id) return res.sendStatus(400);
    const { rows } = await db.query<{ content: string }>(imageSql, [id]);
    if (!rows[0]) return res.sendStatus(404);
    const image = decodeImage(rows[0].content);
    if (!image) return res.sendStatus(422);
    cacheable(res).set('X-Content-Type-Options', 'nosniff').type(image.mime).send(image.bytes);
  });

  app.use(handleError);
  app.use(express.static('dist/reader/browser'));
  return app;
}
