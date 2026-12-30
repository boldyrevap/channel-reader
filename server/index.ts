import { Pool } from 'pg';
import { createApp } from './app.ts';

if (!process.env.DATABASE_URL && !process.env.PGDATABASE) {
  throw new Error('Set DATABASE_URL or PGDATABASE to the dedicated test database.');
}

const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 2000,
  statement_timeout: 4000,
});
db.on('error', error => console.error('Idle database connection failed', error.message));

const app = createApp(db);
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
