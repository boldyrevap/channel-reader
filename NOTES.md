# Implementation notes

## What assumptions did you make?

All viewers see the same messages. Only unread counts vary. Opening a channel leaves read receipts unchanged. An image stays the same for the lifetime of its message ID.

A message expires at equality. The feed runs oldest first, and the higher ID wins a tie for latest. Node and PostgreSQL share a clock. The browser estimates its offset and rechecks deadlines when the tab becomes visible. Expiry removes content from the page. A private browser cache may still hold a copy.

## What did you change or reject in the AI's output, and why?

I kept the conversation visible when a viewer change failed. The feed still worked, so only the channel list needed a retry.

ETags removed unchanged response bodies, but a text insert still resent every inline image. Moving images to a separate endpoint cut the median poll after an insert from 13.28 MB to 0.16 MB on a channel with 980 text messages and 20 PNGs.

I expected native lazy loading to limit the initial requests. Chrome fetched all 20 files, and the feed sometimes lost its place as images expanded. I reserved space before loading and used Angular’s viewport trigger. Chrome then requested four files on desktop and five at mobile width. I removed the scroll on each image load so a late response cannot pull someone away from older messages.

## Which part of your solution is the weakest?

Every five seconds the server still reads and serializes the full active history. Each image viewed adds a request and a primary-key lookup. For longer conversations I would measure query and rendering costs, then page the history by creation time and ID while keeping expiry local.
