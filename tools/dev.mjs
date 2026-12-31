import { startStack } from "./stack.mjs";
const { stop } = await startStack({ quiet: false });
console.log("\nVow is running locally:\n  Vow              http://vow.localhost:8787\n  Lantern Rooms    http://lantern-rooms.localhost:8787\n  Meridian Coaches http://meridian-coaches.localhost:8787\n  Fennimore House  http://fennimore-house.localhost:8787\n  Fox and Fern     http://fox-and-fern.localhost:8787\n  Juniper & Rye    http://juniper.localhost:8790  (kitchen staff: /kitchen)\n  A florist to connect by hand, MCP only: http://florist.localhost:8792/mcp\n\nThe assistants use a scripted fixture, not an AI model. Press Ctrl+C to stop.\n");
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { stop(); process.exit(0); });
