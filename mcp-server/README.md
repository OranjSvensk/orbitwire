# Orbitwire MCP server

A small [MCP](https://modelcontextprotocol.io) server for Cloudflare Workers that lets AI apps read Orbitwire's data and send stories, conflict updates and notes to its inbox. Writes only ever add a file to `data/inbox/`, where the repo's Inbox Action checks them.

It also runs a timer every 30 minutes that starts the repo's Live update workflow when GitHub's own schedule hasn't run it lately. See [The live update timer](../docs/ai-access.md#the-live-update-timer).

Tools, setup, deploy steps and how to add it to Claude: [docs/ai-access.md](../docs/ai-access.md#the-mcp-server).

```bash
npm install
npm test         # tests with the site and GitHub faked
npm run dev      # local server at http://localhost:8787/mcp
npx wrangler deploy
```
