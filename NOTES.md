# Implementation notes

## What assumptions did you make?

All viewers see the same messages. Only unread counts vary. Opening a channel leaves read receipts unchanged. An image stays the same for the lifetime of its message ID.

A message expires at equality. The feed runs oldest first, and the higher ID wins a tie for latest. Node and PostgreSQL share a clock. The browser estimates its offset and checks deadlines locally, including when a tab becomes visible again. Expiry removes the message from the page. A private browser cache may still hold a copy.

## What did you change or reject in the AI's output, and why?

The first version cleared the conversation when the viewer changed. I reproduced this by returning a 503 for the channel list while Design was open. The feed was healthy, so I kept the selection and made retries target the failed request.

I replaced no-store with private ETag revalidation. Unchanged polls then returned 304, but a new text message still caused every inline image to travel again. I moved image delivery to a separate endpoint and excluded image content in both SQL projections. With 980 text messages and 20 PNGs, the median poll after a text insert fell from 13.28 MB to 0.16 MB. I also checked that an expired image returns 404 even with its previous ETag.

## Which part of your solution is the weakest?

Polling still reads and serializes the full active history every five seconds. The feed and summary can briefly disagree. Separate images add one request and one primary-key lookup per file loaded. For longer conversations I would measure query time and browser rendering, then page the history by creation time and ID while keeping expiry local.
