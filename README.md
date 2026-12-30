# Relay

A read-only channel viewer built with Angular 22, TypeScript 6, Node.js 24 and PostgreSQL. One Express process serves the compiled client, two JSON endpoints and an image endpoint on the same origin.

## Install and build

Use a regular user account on macOS or Linux with NVM and PostgreSQL client tools. From the repository root run these commands.

```sh
nvm install
nvm use
npm ci
npm run check
npm test
npm run build
```

Node executes the server and test files directly. The separate type check matters because Node strips types without checking them. The Angular build checks the templates.

## Run with PostgreSQL

**The original seed truncates all three tables.** Use only a disposable database reserved for this project. The app never runs the seed. Pick one of the following options.

### Existing empty test database

Set `DATABASE_URL` to the connection URL of your dedicated test database. For example, if you created `relay_test` on localhost with default credentials for your OS user, run the following in the same terminal.

```sh
export DATABASE_URL=postgresql://localhost/relay_test
psql -X -v ON_ERROR_STOP=1 -d "$DATABASE_URL" -f seed.sql &&
  npm run test:db &&
  npm start
```

### Private temporary cluster

If you have the server tools on PATH, this creates a fresh cluster in a private directory. It only listens on a local Unix socket. Stop if setup fails.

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

After the demo, stop Node with Ctrl+C. For the private cluster only, run `pg_ctl -D "$PGHOST/data" stop` in the same shell. The temporary directory stays available for inspection.

## Try it

Open [Relay](http://127.0.0.1:3100). Set `PORT` before starting if 3100 is busy. Rebuild after client edits. On a phone, open the menu next to the channel name. The viewer selector is at the bottom of the channel list.

The first active message expires one minute after seeding. To reset deadlines, rerun only the seed command for your chosen test database. Hover over a badge or press Tab to focus a channel and see its unread count. Escape dismisses the hint. Opening a channel leaves read receipts unchanged.

| Viewer immediately after seeding | General | Announcements | Design | Support | Random |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 3 | 3 | 2 | 0 | 0 |
| 2 | 2 | 3 | 2 | 0 | 0 |
| 3 | 2 | 3 | 3 | 0 | 0 |

For a live test, open General. In a second terminal connect with `psql -X -d postgresql://localhost/relay_test` using your chosen URL. For the private cluster use `psql -X -h /tmp/relay.XXXXXXXX -p 55432 -d relay_test`, replacing the directory with the path printed during setup.

```sql
INSERT INTO messages (channel_id, type, content, expires_at)
VALUES (1, 'text', 'Temporary update', now() + interval '20 seconds');
```

Wait for the next five-second poll. Stop Node with Ctrl+C and keep the tab open. The new message and its preview should disappear on expiry. Run `npm start` again in the original shell and wait for Live to return.

## Tests

| Command | Coverage |
| --- | --- |
| `npm test` | Expiry boundaries, image filtering, scheduled polls, cancellation, recovery, invalid requests and port conflicts. No database needed. |
| `npm run test:db` | Checks channel summaries, feeds, binary image delivery and HTTP revalidation for all three routes. Each test uses a read-only transaction against the original seed. Run before inserting extra rows. Reload if the seed is over five hours old. |
| `npm run test:ui` | Builds the client and runs the Playwright suite on port 3168 with intercepted HTTP responses. No database needed. |

For the browser suite, install Chromium once with `npx playwright install chromium` or use an installed Google Chrome with `CHROME_CHANNEL=chrome npm run test:ui`. The tests cover clock skew, offline expiry, recovery, switching viewers, simultaneous deadlines, tab resume, scrolling, unread hints, keyboard focus, image request counts, delayed responses and retry.

## API and timing

- `GET /api/channels?userId=1` returns every channel by ID with `latest` (message or null), `unread_count` and `next_unread_expiry`.
- `GET /api/channels/1/messages` returns active messages in ascending `(created_at, id)` order. An empty or unknown channel yields `[]`.
- `GET /api/messages/10/image` returns the decoded bytes of an active image. Missing, expired and text messages return 404. Unsupported or malformed image data returns 422 when detected by the server.
- All routes accept positive PostgreSQL integer IDs. Invalid input returns 400, common connection failures and database timeouts return 503, and unexpected errors return 500. The UI stops retrying a rejected ID until the selection changes.
- Successful responses include `X-Server-Time` in Unix milliseconds. The browser estimates its clock offset, checks absolute deadlines locally and rechecks on tab visibility changes. Network delay and timer scheduling can affect precision.

Each endpoint uses one parameterized statement in [server/queries.ts](server/queries.ts). The viewer ID is part of the read join. The composite primary key allows at most one match per message. Window aggregates count unread rows before `DISTINCT ON` picks the latest message per channel. A final left join keeps channels without active messages.

The browser polls the list and selected feed independently. When a preview or count becomes stale, one extra summary refresh handles simultaneous expirations. An ellipsis means the count is unknown. A hidden badge means zero. On a failed viewer switch the shared feed stays visible.

## Image delivery

The seed still stores Base64 data URLs. Both polling queries return `content: null` for image messages, including the latest preview. The UI shows “Image” in the list and builds the image URL from the message ID in the selected feed.

[Attachment](src/attachment.ts) uses Angular’s `@defer (on viewport)` to create the image near the visible part of the feed. A 240 px vertical scroll margin gives the browser roughly one card of lead time where supported. The placeholder, image and retry button occupy the same space. The image keeps its proportions with `object-fit: contain`. The feed follows new messages only when the reader is at the bottom. Loading a file never scrolls the feed. Angular tracks rows by ID so an unrelated text update leaves loaded images in place.

The image query checks the message type and expiry before every response, including a conditional request. The server checks the data URL and raster signature, then sends PNG, JPEG, GIF or WebP bytes with `nosniff`. The browser performs the full decode. In Design, message 10 displays a 160 × 90 PNG. Message 11 has an invalid PNG signature. Select **Image unavailable** to retry only that file after a failure.

## Conditional requests

All three endpoints use Express ETags and `Cache-Control: private, no-cache`. A browser may store a response locally and must revalidate it before reuse. The viewer ID is part of the summary URL. The feed URL depends only on the channel. API errors use `no-store`.

On a repeat poll, the browser sends the cached tag in `If-None-Match`. If the JSON is unchanged, Express sends `304 Not Modified` with a fresh `X-Server-Time` and no body. The browser gives Angular the cached JSON with updated headers. If the JSON changes, Express sends `200 OK` with the full snapshot and its new tag. Each poll still runs SQL and serializes the result.

To check this in Chrome, leave **Disable cache** unchecked in the Network panel. Open Design and wait five seconds. Inspect the next `/api/channels/3/messages` request for `If-None-Match` and a 304. Insert a message into channel 3 to see the next poll return 200. [The HTTP tests](tests/etag.integration.ts) exercise all routes without requiring a browser.

## Local comparison

I compared the previous inline version (`11c8149`) with separate delivery in the same local PostgreSQL database. I added 980 text rows and 20 distinct 512 × 320 PNGs to Random. Each measurement includes the channel list and selected feed. The table counts response body bytes, excluding headers.

| Scenario | Inline | Separate |
| --- | ---: | ---: |
| All 20 files viewed, including initial JSON | 13,930,712 | 9,994,184 |
| Unchanged poll with ETags | 0 | 0 |
| Poll after a text insert, median of ten runs, rounded | 13,275,526 | 155,430 |

After a text insert, the median payload fell by 98.8% on this image-heavy fixture. The remaining JSON still grows with active history.

### Opening the channel in Chrome

I also compared the previous native lazy loading (`496cf3b`) with viewport deferral using the same fixture. I ran three trials per viewport and version. Each trial opened Random in a fresh browser context with the 20 images at the end of the feed. These counts cover image requests only.

| Viewport | Previous | Deferred | Extra files on the next poll |
| --- | ---: | ---: | ---: |
| 1360 × 900 | 20 | 4 | 0 |
| 390 × 844 | 20 | 5 | 0 |

Scrolling into older messages loads more files. Viewing every attachment can still require 20 image requests and one database lookup per file. The counts depend on viewport size, message order and browser behavior.

## Index candidates

The supplied schema is unchanged. Before adding indexes, compare plans on representative data with `EXPLAIN (ANALYZE, BUFFERS)`.

- `messages (channel_id, created_at DESC, id DESC)` matches the latest-first ordering and supports a reverse scan for one channel.
- If most rows have expired, test `messages (expires_at)` across channels or `messages (channel_id, expires_at)` within a channel. The latter still requires a sort by creation time.
- The existing `message_reads (message_id, user_id)` key supports point lookups. Consider `(user_id, message_id)` only if selecting one viewer’s reads dominates.

See [NOTES.md](NOTES.md) for assumptions and trade-offs.
