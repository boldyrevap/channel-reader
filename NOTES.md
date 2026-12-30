# Implementation notes

## What assumptions did you make?

Everyone sees the same messages. I used the viewer ID only to count unread messages. Opening General leaves the read receipts in the seed untouched.

Messages 8 and 9 in Announcements have the same timestamp. I used the higher ID to break ties, so the preview shows message 9. A message disappears as soon as its expiry time is reached. I assumed Node and PostgreSQL agree on the time and that an image stays the same for its message ID.

## What did you change or reject in the AI's output, and why?

In the first AI draft, a failed request for a new viewer’s counts could clear the conversation. The messages were still valid, so I kept the feed open and replaced the counts with an ellipsis until the request succeeds.

ETags helped when nothing changed, but one new line of text still caused every inline image to be sent again. I moved images to a separate endpoint. Chrome then fetched all 20 test images on opening the channel, even with native lazy loading. Reserving space and using Angular’s viewport trigger brought that down to four on desktop and five at phone width.

## Which part of your solution is the weakest?

Every five seconds the server still queries and serializes the whole active feed, even for a 304. With longer conversations I’d page older messages by creation time and ID. Expiry would stay local so it still works offline. A private browser cache may still hold a copy after the message disappears.
