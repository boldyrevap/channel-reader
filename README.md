# Relay

A read-only channel viewer built with Angular 22, TypeScript 6, Node.js 24 and PostgreSQL. Express serves the UI and API together.

## Build

On macOS or Linux, use a regular account with NVM and PostgreSQL client tools. Run these commands from the repository root.

```sh
nvm install
nvm use
npm ci
npm run check
npm test
npm run build
```

## Run

**The supplied seed truncates all three tables.** Choose one option below. Use a separate, disposable database and keep the same terminal open.

### Existing empty database

Replace the example URL with your test database URL.

```sh
export DATABASE_URL=postgresql://localhost/relay_test
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -f seed.sql &&
  npm run test:db &&
  npm start
```

### Temporary local database

With PostgreSQL server tools on your PATH, these commands start a private cluster on a Unix socket.

```sh
unset DATABASE_URL PGUSER PGSERVICE PGHOSTADDR
export PGHOST="$(mktemp -d /tmp/relay.XXXXXXXX)"
export PGPORT=55432 PGDATABASE=relay_test
echo "$PGHOST"
initdb -D "$PGHOST/data" --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C &&
  pg_ctl -D "$PGHOST/data" -l "$PGHOST/postgres.log" -o "-h '' -k $PGHOST -p $PGPORT" start &&
  createdb "$PGDATABASE" &&
  psql -X -v ON_ERROR_STOP=1 -f seed.sql &&
  npm run test:db &&
  npm start
```

Stop the app with Ctrl+C. For the temporary cluster, also run `pg_ctl -D "$PGHOST/data" stop` in the same terminal.

## Try it

Open [Relay](http://127.0.0.1:3100). Set `PORT` before starting to use another port. Rebuild after client changes.

- **General** starts with three unread messages for User 1. Opening a channel leaves read receipts unchanged. Switch viewers below the channel list to compare counts. One message expires one minute after seeding.
- **Design** has a valid PNG, a broken image with a retry button and HTML displayed as plain text.
- **Support** has only expired messages. **Random** has none. Both stay in the list.

To check polling, open General and connect to the test database in another terminal. Use `psql -d postgresql://localhost/relay_test` with your own URL or `psql -h /tmp/relay.XXXXXXXX -p 55432 -d relay_test` with the directory printed above.

```sql
INSERT INTO messages (channel_id, type, content, expires_at)
VALUES (1, 'text', 'Temporary update', now() + interval '20 seconds');
```

The message should appear within one five-second poll. Stop Node and leave the tab open. The message and its preview should disappear on time. Run `npm start` again to see the connection recover.

## Tests

- `npm test` runs without PostgreSQL.
- `npm run test:db` checks the API against the original seed in read-only transactions. Run it before inserting extra rows. Reload the seed if it is over five hours old.
- For browser tests, run `npx playwright install chromium` once, then `npm run test:ui`. Alternatively, use an installed Chrome with `CHROME_CHANNEL=chrome npm run test:ui`. The suite uses port 3168 and intercepts API calls.

## API

- `GET /api/channels?userId=1` returns every channel with its latest active message, unread count and next unread expiry.
- `GET /api/channels/1/messages` returns active messages ordered by creation time and ID, oldest first.
- `GET /api/messages/10/image` returns the decoded image while active. Both JSON routes send `content: null` for images. The UI requests files as they approach the viewport.

All three routes use ETags with `Cache-Control: private, no-cache`. Matching conditional requests return 304. See [NOTES.md](NOTES.md) for the trade-offs.

## Index candidates

The schema is unchanged. Check [the queries](server/queries.ts) with `EXPLAIN (ANALYZE, BUFFERS)` on representative data before adding indexes.

- `messages (channel_id, created_at DESC, id DESC)` matches the latest-message ordering and supports a reverse scan for the feed.
- If most messages have expired, test `messages (expires_at)` across channels or `messages (channel_id, expires_at)` for one feed. The latter still needs a sort.
- The existing `message_reads (message_id, user_id)` primary key already supports per-message read checks.
