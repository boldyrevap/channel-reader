# Implementation notes

## What assumptions did you make?

All three viewers see the same channels and messages. Only their unread counts differ. Opening a channel leaves read receipts unchanged. Expiry means removing content from the page. I assume the demo allows the browser to keep a private cached copy.

A message expires at equality. The feed runs oldest first, and the higher ID wins a tie for latest. I assume Node and PostgreSQL share a clock. The browser estimates its offset from server timestamps and checks absolute deadlines again when the tab becomes visible.

## What did you change or reject in the AI's output, and why?

The first version cleared the whole conversation when the viewer changed. I reproduced this by returning a 503 for the channel list while Design was open. The feed request was healthy. I kept the shared channel selection and made retries target the failed request.

I replaced separate timers with one schedule for messages, previews and counts. Simultaneous expirations trigger one summary refresh. Until it succeeds, an ellipsis distinguishes an unknown count from zero.

The first API used `no-store`. With Design open, an unchanged poll resent 2,104 bytes of JSON across two requests. I switched to private revalidation with Express ETags. I verified in Chrome that the next unchanged poll returned two 304s with no response bodies. Keeping server time in a header lets the clock update without changing the tag.

## Which part of your solution is the weakest?

Each five-second poll still runs both queries and serializes the results. A single new text message can cause the entire feed, including old Base64 images, to travel again. The feed and summary may also briefly disagree. I would measure query time and response size on representative channels before deciding whether to page the history or serve images separately.
