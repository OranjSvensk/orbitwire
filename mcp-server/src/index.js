// Orbitwire's MCP server, for Cloudflare Workers.
//
// MCP (Model Context Protocol) is the standard way AI apps like Claude use
// outside tools. This server offers:
//
// - read tools (get_today, get_tech, get_markets, get_conflicts, get_conflict) that
//   anyone can use, since the site's data is public anyway;
// - write tools (add_story, add_tech_story, add_conflict_update, add_note,
//   check_submission)
//   that need the server's secret key. They never change the site directly:
//   each one only adds a file to data/inbox/ in the repo, and the repo's
//   Inbox Action checks it before it goes live.
//
// It speaks MCP over "streamable HTTP" at /mcp, and keeps no state between
// requests, so it fits Cloudflare's free plan. Setup: docs/ai-access.md.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import {
  config, getToday, getTech, getMarkets, getConflicts, getConflict,
  sendToInbox, checkSubmission, storyItem, conflictUpdateItem, noteItem, sameKey,
  startLiveUpdate,
} from "./orbitwire.js";

// The site's story sections, from settings.json. A fork with other sections
// sets CATEGORIES in wrangler.toml. TECH_CATEGORIES are the ones that show
// on the Tech tab instead of the News tab ("tab": "tech" in settings.json).
const DEFAULT_CATEGORIES = "local,metro,us,europe,middle-east,asia-pacific,africa,americas,sports,world-finance,tech";
const DEFAULT_TECH_CATEGORIES = "tech";

const INSTRUCTIONS = `Orbitwire is a public daily news and markets site (https://oranjworks.github.io/orbitwire/) for learning and staying informed. It never gives investment advice.
Read tools are open to everyone. Write tools add a file to the repo's inbox; an automatic check then accepts it into the site or turns it away with reasons (see check_submission).
When writing: only cite articles you opened and read, with their https links. Send plain text only, never HTML or code. Keep a neutral tone. For tech news, use add_tech_story after checking get_tech for stories already on the site. For conflicts, cite at least two outlets that aren't all one side's and say who claims what. Never write buy, sell or hold advice.`;

// ---------- input shapes for the write tools ----------

const submittedBy = z.string().min(2).max(60)
  .describe('Who is sending this, like "Claude" or "Claude for Alex". Kept with the item.');

const source = z.object({
  name: z.string().min(2).max(120).describe('The outlet, like "Reuters".'),
  url: z.string().regex(/^https:\/\/\S+$/).max(600).describe("The https link to the article you read."),
});

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("A date, YYYY-MM-DD.");

const storyFields = {
  title: z.string().min(10).max(200),
  summary: z.string().min(20).max(400).describe("One or two plain, neutral sentences."),
  details: z.string().max(1500).optional().describe("A little more, shown when the card is opened."),
  location: z.object({
    name: z.string().min(2).max(80),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
  }).optional().describe("Where to pin the story on the globe."),
  published_at: z.string().optional().describe("When the article was published, in UTC, like 2026-12-17T15:00:00Z."),
  sources: z.array(source).min(1).max(5),
};

const storyInput = (categories) => ({
  submitted_by: submittedBy,
  category: z.enum(categories).describe("The section the story goes in. Sections on the Tech tab (like \"tech\") are better sent with add_tech_story."),
  ...storyFields,
});

// Tech stories have no place on the globe, so no location here.
const { location: _noLocation, ...techFields } = storyFields;
const techStoryInput = {
  submitted_by: submittedBy,
  ...techFields,
  summary: z.string().min(20).max(400).describe("One or two plain, neutral sentences on what happened and why it matters. Plain text, no HTML."),
  sources: z.array(source).min(1).max(5).describe("At least one real article you opened and read, with its https link. Two outlets is better."),
};

const conflictInput = {
  submitted_by: submittedBy,
  conflict: z.string().regex(/^[a-z0-9-]+$/).describe("A conflict id from get_conflicts, like \"sudan\"."),
  date: date.describe("When it happened, or was reported if that's all you know."),
  title: z.string().min(10).max(160),
  summary: z.string().min(40).max(900).describe("Two to four neutral sentences that say who claims what."),
  places: z.array(z.string()).max(6).optional().describe("Names from the conflict's places list (see get_conflict)."),
  disputed: z.boolean().describe("true when accounts contradict each other or can't be confirmed."),
  accounts: z.array(z.object({
    side: z.string().nullable().describe("A party id from get_conflict, or null for an independent voice."),
    who: z.string().min(2).max(120),
    claim: z.string().min(5).max(500),
    source_id: z.string().describe("The id of one of the sources below."),
  })).min(1).max(8),
  sources: z.array(z.object({
    id: z.string().regex(/^[a-z0-9-]{2,40}$/).describe('A short id you make up, like "reuters-1217".'),
    name: z.string().min(2).max(120),
    origin: z.string().min(4).max(120).describe('Who runs it and where, like "Russian state news agency".'),
    side: z.string().nullable().optional().describe("A party id when the source speaks for one side; null for independent outlets."),
    date,
    title: z.string().min(4).max(300).describe("The article's headline."),
    url: z.string().regex(/^https:\/\/\S+$/).max(600),
  })).min(2).max(8).describe("At least two outlets, not all from one side."),
};

const noteInput = {
  submitted_by: submittedBy,
  about: z.string().regex(/^(news|markets|site|conflict:[a-z0-9-]+)$/).describe('"news", "markets", "site", or "conflict:<id>".'),
  text: z.string().min(10).max(1000).describe("The tip or correction, in plain words."),
  sources: z.array(source).max(5).optional(),
};

// ---------- the server ----------

const answer = (value) => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
const problem = (message) => ({ content: [{ type: "text", text: message }], isError: true });

// Runs a tool and turns any error into a message the AI app can read.
const safely = (fn) => async (args) => {
  try {
    return answer(await fn(args));
  } catch (error) {
    return problem(error.message);
  }
};

const READ = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

export function buildServer(env, canWrite) {
  const cfg = config(env);
  const list = (value) => value.split(",").map((c) => c.trim()).filter(Boolean);
  const categories = list(env.CATEGORIES || DEFAULT_CATEGORIES);
  const techCategories = list(env.TECH_CATEGORIES || DEFAULT_TECH_CATEGORIES).filter((c) => categories.includes(c));
  const server = new McpServer({ name: "orbitwire", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  const writer = (fn) => safely(async (args) => {
    if (!canWrite) throw new Error("Writing needs this server's key. Connect with the key (see docs/ai-access.md in the Orbitwire repo).");
    return fn(args);
  });

  server.registerTool("get_today", {
    title: "Today's news",
    description: "Today's briefing (a headline and sourced points per region) and the latest headlines, each with its sources. Optionally only one section.",
    inputSchema: { category: z.enum(categories).optional().describe("Only this News tab section.") },
    annotations: READ,
  }, safely((args) => getToday(cfg, args)));

  server.registerTool("get_tech", {
    title: "Tech news",
    description: "Today's tech briefing from the AI pass and the latest tech stories on the Tech tab (from tech news feeds and from agents), newest first, each with its sources and who added it.",
    inputSchema: {},
    annotations: READ,
  }, safely(() => getTech(cfg, { techCategories })));

  server.registerTool("get_markets", {
    title: "Markets",
    description: "Latest prices and recent price history for the ticker symbols, today's markets brief and why-it-moved notes, and the picks tracker. For learning only, never advice.",
    inputSchema: { symbol: z.string().max(10).optional().describe("Only this symbol, like NVDA.") },
    annotations: READ,
  }, safely((args) => getMarkets(cfg, args)));

  server.registerTool("get_conflicts", {
    title: "Conflicts list",
    description: "The wars and conflicts Orbitwire follows, with their ids.",
    inputSchema: {},
    annotations: READ,
  }, safely(() => getConflicts(cfg)));

  server.registerTool("get_conflict", {
    title: "One conflict",
    description: "One conflict's status, sides (party ids), places, figures with who claims them, dated updates with each side's account, and labelled sources.",
    inputSchema: { id: z.string().regex(/^[a-z0-9-]+$/).describe("A conflict id from get_conflicts.") },
    annotations: READ,
  }, safely((args) => getConflict(cfg, args)));

  server.registerTool("add_story", {
    title: "Add a story",
    description: "Sends a news story to Orbitwire's inbox. An automatic check adds it to the News tab if it passes (real https sources, a known section, not already on the site, no investment advice). Needs the server's key.",
    inputSchema: storyInput(categories),
    annotations: WRITE,
  }, writer((args) => sendToInbox(cfg, storyItem(args), args.title)));

  if (techCategories.length) {
    server.registerTool("add_tech_story", {
      title: "Add a tech story",
      description: "Sends a tech news story to Orbitwire's inbox for the Tech tab. An automatic check adds it if it passes: real https sources, plain text with no HTML, not already on the site (call get_tech first), not older than three days, and no investment advice. Needs the server's key.",
      inputSchema: techStoryInput,
      annotations: WRITE,
    }, writer((args) => sendToInbox(cfg, storyItem({ ...args, category: techCategories[0] }), args.title)));
  }

  server.registerTool("add_conflict_update", {
    title: "Add a conflict update",
    description: "Sends a dated update for one conflict to Orbitwire's inbox. It needs at least two outlets that aren't all one side's, an account for each side that commented, and sides and places taken from get_conflict. Needs the server's key.",
    inputSchema: conflictInput,
    annotations: WRITE,
  }, writer((args) => sendToInbox(cfg, conflictUpdateItem(args), `${args.conflict} ${args.title}`)));

  server.registerTool("add_note", {
    title: "Add a note",
    description: "Sends a tip or correction (for example \"this map area looks out of date\") to Orbitwire's inbox. Notes don't show on the site; the daily AI pass checks them against sources. Needs the server's key.",
    inputSchema: noteInput,
    annotations: WRITE,
  }, writer((args) => sendToInbox(cfg, noteItem(args), args.about.replace(":", " "))));

  server.registerTool("check_submission", {
    title: "Check a submission",
    description: "Says whether a file sent with add_story, add_tech_story, add_conflict_update or add_note is still waiting, was accepted, or was turned away (with the reasons). Needs the server's key.",
    inputSchema: { file: z.string().describe("The file name the add_ tool returned.") },
    annotations: READ,
  }, writer((args) => checkSubmission(cfg, args)));

  return server;
}

// ---------- HTTP ----------

// The key can come in a header, or as the last part of the address for
// apps that can't send headers: https://<worker>/mcp/<key>
function givenKey(request, url) {
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  const header = request.headers.get("x-orbitwire-key");
  if (header) return header.trim();
  const parts = url.pathname.split("/").filter(Boolean);
  return parts[0] === "mcp" && parts[1] ? decodeURIComponent(parts[1]) : "";
}

const HELP = `Orbitwire MCP server

Connect an MCP client to /mcp (streamable HTTP). Reading is open to everyone.
Writing needs the server's key, sent as "Authorization: Bearer <key>" or as /mcp/<key>.
Setup and tools: https://github.com/OranjWorks/orbitwire/blob/main/docs/ai-access.md
`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);

    if (parts.length === 0 && request.method === "GET") {
      return new Response(HELP, { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (parts[0] !== "mcp" || parts.length > 2) {
      return new Response("Not found. The MCP endpoint is /mcp.\n", { status: 404 });
    }

    const key = givenKey(request, url);
    // A wrong key is turned away, rather than quietly treated as read-only,
    // so a typo in the key shows up straight away.
    if (key && !sameKey(key, env.WRITE_KEY)) {
      return new Response("Wrong key.\n", { status: 401 });
    }

    const server = buildServer(env, Boolean(key));
    // No sessions: each request stands alone, and answers come back as
    // plain JSON. That keeps the Worker small and free of stored state.
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(request);
  },

  // Runs on the Cron Trigger in wrangler.toml (every 30 minutes) and starts
  // the repo's Live update workflow if GitHub hasn't run it recently.
  // Results go to the Worker's logs (Cloudflare dashboard, or wrangler tail).
  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        const result = await startLiveUpdate(config(env), { workflow: env.LIVE_WORKFLOW || "live-update.yml" });
        console.log(`Live update timer: ${result.started ? "" : "skipped, "}${result.reason}`);
      } catch (error) {
        console.error(`Live update timer failed: ${error.message}`);
      }
    })());
  },
};
