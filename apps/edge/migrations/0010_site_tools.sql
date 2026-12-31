-- An outside service is reached by our server over MCP, or by the couple's own browser through an agentic site's bridge.
ALTER TABLE connections ADD COLUMN via TEXT NOT NULL DEFAULT 'mcp';
