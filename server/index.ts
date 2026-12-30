import express, { type ErrorRequestHandler } from 'express';
import { Pool } from 'pg';
import { channelsSql, messagesSql } from './queries.ts';

if (!process.env.DATABASE_URL && !process.env.PGDATABASE) {
  throw new Error('Set DATABASE_URL or PGDATABASE to the dedicated test database.');
}

const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 2000,
  statement_timeout: 4000,
});
db.on('error', error => console.error('Idle database connection failed', error.message));

function parseId(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) return null;
  const id = Number(value);
  return id <= 2147483647 ? id : null;
}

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
  res.set('X-Server-Time', String(Date.now())).json(result.rows);
});

app.get('/api/channels/:channelId/messages', async (req, res) => {
  const channelId = parseId(req.params.channelId);
  if (!channelId) return res.status(400).json({ error: 'Invalid channel ID' });
  const result = await db.query(messagesSql, [channelId]);
  res.set('X-Server-Time', String(Date.now())).json(result.rows);
});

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
app.use(handleError);
app.use(express.static('dist/reader/browser'));

const port = Number(process.env.PORT ?? 3100);
const server = app.listen(port, '127.0.0.1', error => {
  if (error) {
    console.error('Unable to start server', error.message);
    process.exitCode = 1;
    return;
  }
  console.log(`Listening on http://127.0.0.1:${port}`);
});
function shutdown() {
  server.close(() => db.end());
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
