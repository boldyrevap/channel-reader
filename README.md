# Relay

A read-only channel viewer built with Angular 22, TypeScript 6, Node.js 24 and PostgreSQL. One Express process serves the compiled client and two JSON endpoints on the same origin. Node runs the server and tests directly from TypeScript. Run the separate type check because Node strips types without checking them.

## Run locally

Use macOS or Linux with NVM and PostgreSQL server tools (`initdb`, `pg_ctl`, `createdb`, `psql`) on PATH. The commands below start a private, socket-only test cluster as your regular OS user. Run them in order from the repository root, in the same terminal.

```sh
nvm install
nvm use
npm ci
npm run check
npm test
npm run build
```

**The supplied seed truncates all three tables.** Only load it in the new disposable database. Stop if cluster setup fails.

```sh
unset DATABASE_URL PGUSER PGSERVICE
export PGHOST="$(mktemp -d /tmp/relay.XXXXXXXX)"
export PGPORT=55432 PGDATABASE=relay_test
initdb -D "$PGHOST/data" --auth-local=trust --auth-host=reject --encoding=UTF8 --locale=C &&
  pg_ctl -D "$PGHOST/data" -l "$PGHOST/postgres.log" -o "-h '' -k $PGHOST -p $PGPORT" start &&
  createdb "$PGDATABASE" &&
  psql -X -v ON_ERROR_STOP=1 -f seed.sql
npm run test:db
npm start
```

Open [Relay](http://127.0.0.1:3100). Choose a channel on the left and change the viewer at the bottom. On a phone, open the menu next to the channel name. The first message to expire disappears one minute after seeding. To reset deadlines, stop Node with Ctrl+C, rerun the seed command in the same test environment and start Node again. Rebuild after client edits.

To stop the private database after the demo, run `pg_ctl -D "$PGHOST/data" stop` in the same shell. The temporary directory stays available for inspection. You can also use an existing **dedicated disposable** PostgreSQL database by setting `DATABASE_URL` for Node and passing the same URL to `psql`. The app never runs the seed. Set `PORT` to change the HTTP port.

## Check the behaviour

`npm test` exercises polling, cleanup, failure recovery, expiry and image filtering without a database. `npm run test:db` reads the original seed in one consistent transaction. Run it before inserting extra rows. It accounts for the fast expirations in General.

| Viewer after a fresh seed | General | Announcements | Design | Support | Random |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 3 | 3 | 2 | 0 | 0 |
| 2 | 2 | 3 | 2 | 0 | 0 |
| 3 | 2 | 3 | 3 | 0 | 0 |

For a live test, open General. In a second terminal, set `PGHOST` to the directory printed by `echo "$PGHOST"` in the setup shell. Use the same port and database.

```sh
psql -X -h "$PGHOST" -p 55432 -d relay_test -c "
  INSERT INTO messages (channel_id, type, content, expires_at)
  VALUES (1, 'text', 'Temporary update', now() + interval '20 seconds')"
```

Wait for the next five-second poll. Stop Node with Ctrl+C and keep the tab open. The new message and its preview should disappear on expiry. Run `npm start` again and wait for Live to return.

## API and data access

- `GET /api/channels?userId=1` returns every channel in ID order with `latest` (message or null), `unread_count` and `next_unread_expiry`. The last field tells the UI when a cached count could become wrong.
- `GET /api/channels/1/messages` returns active messages in ascending `(created_at, id)` order. An empty or unknown channel yields `[]`.
- Both accept positive PostgreSQL integer IDs. Invalid IDs return 400. Database failures return 503. Each endpoint uses one parameterized statement in [server/queries.ts](server/queries.ts).

The read join includes the viewer ID. Its composite primary key allows at most one match per message. Window aggregates count unread rows before `DISTINCT ON` picks the latest message per channel. A final left join keeps channels without active messages.

## Index candidates

No schema changes are applied. On larger data I would compare plans with `EXPLAIN (ANALYZE, BUFFERS)` before adding indexes.

- `messages (channel_id, created_at DESC, id DESC)` matches the latest-first ordering and supports a reverse scan for one channel.
- If most rows have expired, test `messages (expires_at)` for the all-channel filter or `messages (channel_id, expires_at)` for a single channel. The latter still requires sorting by creation time.
- The existing `message_reads (message_id, user_id)` key supports point lookups. Consider `(user_id, message_id)` only if selecting one viewer’s reads dominates.

See [NOTES.md](NOTES.md) for assumptions and trade-offs.
