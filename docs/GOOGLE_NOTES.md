# Google Calendar, Drive and Sheets notes

Read from official Google pages on 30 December 2026. No Google service was called. **Official facts first; our choices are at the end.**

## Official MCP servers

All three are generally available and need our own OAuth client: `calendarmcp`, `drivemcp` and `sheetsmcp` under `googleapis.com/mcp/v1` ([setup](https://developers.google.com/workspace/guides/configure-mcp-servers)). Free tier: 5,000 MCP requests a day per project and product ([tiers](https://developers.google.com/workspace/guides/quota-usage-tiers)).

| Need | MCP | REST |
| --- | --- | --- |
| Free/busy | Suggests free slots only | [`POST /calendar/v3/freeBusy`](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) |
| Create an event once | **No.** No client-chosen id; marked non-idempotent | [`POST …/events`](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert) with our own `id` (`a-v0-9`). A repeat gives 409 |
| Update only if unchanged | **No** etag | [`PUT …/events/{id}`](https://developers.google.com/workspace/calendar/api/guides/version-resources) with `If-Match`. Stale gives 412 |
| Upload into a folder | Yes | [Multipart upload](https://developers.google.com/workspace/drive/api/guides/manage-uploads), up to 5 MB, with a [pre-made id](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/generateIds) so a repeat gives 409 |
| Write cells | Yes | [`values:batchUpdate`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchUpdate), `RAW` so text is never a formula |
| Create a spreadsheet | **No** | Drive `files.create` with the spreadsheet type |

## Access and sign-in

- Least scopes: `calendar.freebusy`, `calendar.app.created` (only a calendar our app made), `drive.file` (only files our app made or the person picked; also covers Sheets).
- Authorise at `accounts.google.com/o/oauth2/v2/auth`, exchange at `oauth2.googleapis.com/token`, revoke at `oauth2.googleapis.com/revoke`. `access_type=offline`. People can grant only some scopes, so read `scope` in the answer.
- While the Google project is in "Testing", sign-ins end after 7 days and only 100 listed people can use it.
- Event invitations send mail by default. `sendUpdates=none` stops that.

## Policy to watch

From 1 February 2027, tools "driven by an AI Agent" must use Google's MCP servers or its CLI ([release notes](https://developers.google.com/workspace/release-notes), [terms](https://workspace.google.com/terms/ai-tools/)). Whether that covers our case is unclear.

## Our choices

- REST, because MCP lacks the three things the brief asks for: creating an event once, updating only if unchanged, and making a spreadsheet.
- A person's click starts every Google call, with values from fixed code. No agent has a Google tool. Review this before February 2027.

## Not settled

Whether Calendar scopes need Google's verification; `If-Match` on `PATCH`; whether a deleted event's id can be reused.
