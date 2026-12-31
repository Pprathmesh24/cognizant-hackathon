# MCP and Claude connector notes

Read from official pages on 30 December 2026. **Official facts, not our choices.** `S` = <https://modelcontextprotocol.io/specification>, `C` = <https://claude.com/docs/connectors>.

## Transport

- Current revision: `2026-07-28`. Claude first calls `server/discover` and falls back to `initialize`, so one endpoint must serve both eras (S/versioning, C/building/elicitation).
- **Modern (2026-07-28):** no sessions, no GET stream, no `initialize`. Requests carry `MCP-Protocol-Version`, `Mcp-Method`, and `Mcp-Name` for `tools/call`; `params._meta` holds `io.modelcontextprotocol/protocolVersion` and `…/clientCapabilities`. Results carry `resultType: "complete"`, and lists carry `ttlMs` and `cacheScope`.
- **Older (2025-06-18, 2025-11-25):** `initialize`, `notifications/initialized` (202), `ping`, `tools/list`, `tools/call`. No session id is needed.

| Case | Answer |
| --- | --- |
| Header missing or different from the body | 400, `-32020` |
| Required `_meta` missing | 400, `-32602` |
| Unsupported version | 400, `-32022` with `data: {supported, requested}` |
| Unknown method | 404, `-32601` |
| Notification | 202, no body |
| Bad `Origin` | 403. Allow a missing one |
| GET, DELETE | 405 |

## Authorisation

- No token: 401 with `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp", scope="…"`. Too little scope: 403 with `error="insufficient_scope"`.
- `resource` must equal the address the user typed. The authorisation server's `issuer` must match exactly.
- PKCE S256. The client is identified by a metadata document at its own HTTPS address: its `client_id` must equal that address and the redirect must be listed. Dynamic registration is deprecated but allowed.
- Refresh tokens rotate. A dead one returns `invalid_grant`. Return `iss` on redirects and say so in the metadata.

## Claude

- Callback: `https://claude.ai/api/mcp/auth_callback`. Client document: `https://claude.ai/oauth/mcp-oauth-client-metadata`.
- Discovery and token calls time out after 10 s. Results may be up to about 150,000 characters.
- Tools should declare `title`, `readOnlyHint` and `destructiveHint`.
- Needs public HTTPS on port 443, reachable from Anthropic's addresses. **So it cannot be tested locally.**
- To add it: <https://claude.ai/customize/connectors>, **Add**, **Add custom connector**, paste the `/mcp` address, **Connect**, approve.

Test client: `@modelcontextprotocol/client` 2.6.0, which negotiates both eras.

## Not settled by the pages read

Which Claude products already use 2026-07-28; what `Origin` Claude sends; a recommended token lifetime.
