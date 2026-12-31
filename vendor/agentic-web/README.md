# Vendored from cognizant-ai-labs/agentic-web

Commit `7d00d2bb923befe3646601a513a8fcd0c816bb74` (29 December 2026), Apache 2.0. Checked against upstream HEAD on 30 December 2026: same commit.

- `skills/agentify-website/runtime/`: official browser runtime, unmodified
- `conformance/`: official checker, unmodified
- `skills/agentify-website/{scripts,templates}`: the partner check and the bridge page

The folder layout matches upstream because the checker imports the runtime by relative path.

Do not edit. `npm run vendor:check` compares every file with `SHA256SUMS`.
