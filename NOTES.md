# Implementation notes

## What assumptions did you make?

All three viewers see the same channels and messages. Only their unread counts differ. Opening a channel leaves read receipts unchanged. The schema has no sender, so the feed shows message content and timestamps without invented identities.

A message expires at equality. The feed runs oldest first, and the higher ID wins a tie for latest. I assume Node and PostgreSQL share a clock. The browser estimates its offset from server timestamps and checks absolute deadlines again when the tab becomes visible.

## What did you change or reject in the AI's output, and why?

The first version cleared the whole conversation when the viewer changed. I reproduced this by returning a 503 for the channel list while Design was open. The feed request was healthy. I kept the shared channel selection and made retries target the failed request.

I also replaced separate timer scans with one schedule covering messages, previews and unread counts. The first UI hid a stale badge just like a zero. Now an ellipsis means the count is unknown, and simultaneous expirations trigger one summary refresh. The client cannot infer the exact next count from a single summary.

The initial setup picked Angular 21 around the laptop’s existing Node version. I pinned Node 24 LTS with NVM so the project could use Angular 22 and TypeScript 6 without changing other projects.

## Which part of your solution is the weakest?

Five-second polling transfers complete snapshots. A large Base64 image can travel twice, and the feed and summary can briefly reflect different database snapshots. I would measure response sizes first. If images dominate, I would separate image delivery from metadata. For long histories I would page by creation time and ID while keeping expiry local.
