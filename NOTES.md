# Implementation notes

## What assumptions did you make?

Opening a channel leaves read receipts unchanged. The brief asks for a viewer, and the seed already defines who read each message. Users 1–3 can inspect the same feed with different unread counts. The schema has no sender, so I show the message and its timestamps without inventing identities.

A message expires at equality. I use the higher ID to break a tie for latest and display the feed oldest first. Browser and database clocks are assumed to agree. The countdown uses absolute timestamps and checks them again when the tab becomes visible.

## What did you change or reject in the AI's output, and why?

The first setup chose Angular 21 to fit the machine’s existing Node version. I switched to Angular 22 and TypeScript 6 and pinned Node 24 LTS with NVM. That makes the runtime a project decision and keeps other projects working.

The first timer implementation walked messages and previews separately and scheduled its own next callback. I replaced it with one list of deadlines and a timer managed by Angular’s effect cleanup. This also covers unread counts. A badge disappears when its first unread message expires until a fresh count arrives. The client cannot infer the exact next count from a single summary.

## Which part of your solution is the weakest?

Both endpoints return complete snapshots every five seconds. This is easy to recover from after a failed request, but the latest image can travel twice and a busy channel would repeatedly transfer old Base64 data. The two responses can also briefly reflect different database snapshots. I would measure payload sizes first. If images dominate, I would separate image delivery from metadata. For longer histories, I would page by creation time and ID and keep local expiry independent of network requests.
