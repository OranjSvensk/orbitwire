// Tests for the MCP server. They run the Worker in Node with the site and
// GitHub's API faked, so no network, token or Cloudflare account is needed:
//
//   npm test

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { inboxFileName, sameKey } from "../src/orbitwire.js";

const ENV = {
  SITE_URL: "https://site.test/orbitwire/",
  GITHUB_REPO: "Someone/orbitwire",
  GITHUB_BRANCH: "main",
  GITHUB_TOKEN: "test-token",
  WRITE_KEY: "test-key-123",
};

// What the fake site serves.
const SITE = {
  "data/news.json": { updated_at: "2026-12-17T18:00:00Z", stories: [{ id: "rss-1", category: "us", title: "A headline", summary: "S", location: { name: "Denver", lat: 1, lon: 2 }, published_at: "2026-12-17T17:00:00Z", sources: [{ name: "AP", url: "https://apnews.com/x" }] }] },
  "data/contributed/stories.json": { stories: [{ id: "sub-1", category: "tech", title: "An agent's tech story", summary: "S", published_at: "2026-12-17T16:00:00Z", sources: [{ name: "Ars Technica", url: "https://arstechnica.com/y" }], contributed_by: "Gemini" }] },
  "data/ai/today.json": { date: "2026-12-17", tech: { headline: "Chips day", points: [{ text: "A chip point.", sources: [{ name: "BBC News", url: "https://www.bbc.com/z" }] }] }, news: { headline: "Day", sections: [{ category: "us", title: "US", points: [] }] }, markets: { headline: "Up", summary: "Rose", sources: [], why_it_moved: [{ symbol: "NVDA", text: "Chips", sources: [] }], worth_a_closer_look: [] } },
  "data/ai/picks.json": { picks: [{ date: "2026-12-17", symbol: "MU", reason: "Earnings", sources: [] }] },
  "data/markets.json": { updated_at: "2026-12-17T18:00:00Z", stocks: [{ symbol: "NVDA", name: "NVIDIA", price: 200, change: 2, change_pct: 1, history: [198, 200] }] },
  "data/conflicts/index.json": { updated: "2026-12-17", conflicts: [{ id: "sudan", file: "sudan.json", name: "Sudan war", region: "Africa", place: "Kordofan", lat: 13, lon: 30 }] },
  "data/conflicts/sudan.json": { id: "sudan", name: "Sudan war", as_of: "2026-12-17", parties: [{ id: "saf" }, { id: "rsf" }], view: { bbox: [1, 2, 3, 4] }, areas: [{ id: "a", party: "rsf", polygon: [[1, 2]] }], places: [], updates: [], sources: [] },
};

let calls; // every request the Worker made
let github; // fake GitHub files: path -> { status, body }

beforeEach(() => {
  calls = [];
  github = {};
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.startsWith(ENV.SITE_URL)) {
      const body = SITE[url.slice(ENV.SITE_URL.length)];
      return body ? Response.json(body) : new Response("", { status: 404 });
    }
    const prefix = `https://api.github.com/repos/${ENV.GITHUB_REPO}/contents/`;
    if (url.startsWith(prefix)) {
      const path = url.slice(prefix.length).split("?")[0];
      if (init.method === "PUT") return Response.json({ content: { path } }, { status: 201 });
      const hit = github[path];
      return hit ? new Response(hit, { status: 200 }) : new Response("{}", { status: 404 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
});

// Sends one MCP request to the Worker and returns the JSON answer.
let nextId = 1;
async function rpc(method, params = {}, { path = "/mcp", headers = {} } = {}) {
  const response = await worker.fetch(new Request(`https://worker.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  }), ENV);
  return { status: response.status, body: response.status === 200 ? await response.json() : await response.text() };
}

const callTool = (name, args, opts) => rpc("tools/call", { name, arguments: args }, opts);
const result = (r) => JSON.parse(r.body.result.content[0].text);
const KEY = { headers: { authorization: `Bearer ${ENV.WRITE_KEY}` } };

const STORY = {
  submitted_by: "Test",
  category: "us",
  title: "A test headline about the United States",
  summary: "One neutral sentence about what happened today.",
  sources: [{ name: "AP", url: "https://apnews.com/article/test" }],
};

test("starts up and lists its tools", async () => {
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.serverInfo.name, "orbitwire");
  const list = await rpc("tools/list");
  const names = list.body.result.tools.map((t) => t.name).sort();
  assert.deepEqual(names, ["add_conflict_update", "add_note", "add_story", "add_tech_story", "check_submission", "get_conflict", "get_conflicts", "get_markets", "get_tech", "get_today"]);
});

test("read tools work without a key", async () => {
  const today = result(await callTool("get_today", {}));
  assert.equal(today.headline, "Day");
  assert.equal(today.stories[0].place, "Denver");
  const markets = result(await callTool("get_markets", { symbol: "nvda" }));
  assert.equal(markets.stocks[0].symbol, "NVDA");
  assert.equal(markets.why_it_moved.length, 1);
  const conflict = result(await callTool("get_conflict", { id: "sudan" }));
  assert.equal(conflict.areas[0].polygon, undefined, "map outlines are left out");
  const missing = await callTool("get_conflict", { id: "mars" });
  assert.equal(missing.body.result.isError, true);
  assert.match(missing.body.result.content[0].text, /sudan/);
});

test("write tools refuse without a key and never call GitHub", async () => {
  const r = await callTool("add_story", STORY);
  assert.equal(r.body.result.isError, true);
  assert.match(r.body.result.content[0].text, /key/);
  assert.equal(calls.filter((c) => c.url.includes("api.github.com")).length, 0);
});

test("a wrong key is turned away", async () => {
  const header = await rpc("tools/list", {}, { headers: { authorization: "Bearer nope" } });
  assert.equal(header.status, 401);
  const inPath = await rpc("tools/list", {}, { path: "/mcp/nope" });
  assert.equal(inPath.status, 401);
});

test("add_story with the key creates one inbox file", async () => {
  const r = await callTool("add_story", STORY, KEY);
  const out = result(r);
  const puts = calls.filter((c) => c.init.method === "PUT");
  assert.equal(puts.length, 1);
  assert.match(puts[0].url, /\/contents\/data\/inbox\/\d{4}-\d{2}-\d{2}-story-a-test-headline-about-the-united-states-[a-f0-9]{6}\.json$/);
  assert.equal(puts[0].init.headers.authorization, "Bearer test-token");
  const body = JSON.parse(puts[0].init.body);
  assert.equal(body.branch, "main");
  assert.match(body.message, /^Added a story to the inbox from Test$/);
  const item = JSON.parse(Buffer.from(body.content, "base64").toString("utf8"));
  assert.deepEqual(item, { type: "story", ...STORY });
  assert.equal(out.status, "waiting for the inbox check");
});

test("get_tech returns the tech briefing and only tech stories", async () => {
  const tech = result(await callTool("get_tech", {}));
  assert.equal(tech.headline, "Chips day");
  assert.equal(tech.briefing.length, 1);
  assert.deepEqual(tech.stories.map((s) => s.id), ["sub-1"]);
  assert.equal(tech.stories[0].added_by, "Gemini");
});

test("add_tech_story files a story in the tech section", async () => {
  const { category, ...rest } = STORY;
  const r = await callTool("add_tech_story", { ...rest, title: "A test headline about a new laptop chip" }, KEY);
  assert.equal(r.body.result.isError, undefined);
  const puts = calls.filter((c) => c.init.method === "PUT");
  assert.equal(puts.length, 1);
  const item = JSON.parse(Buffer.from(JSON.parse(puts[0].init.body).content, "base64").toString("utf8"));
  assert.equal(item.type, "story");
  assert.equal(item.category, "tech");
  assert.equal(item.title, "A test headline about a new laptop chip");
});

test("add_tech_story refuses without a key", async () => {
  const { category, ...rest } = STORY;
  const r = await callTool("add_tech_story", rest);
  assert.equal(r.body.result.isError, true);
  assert.equal(calls.filter((c) => c.init.method === "PUT").length, 0);
});

test("the key also works at the end of the address", async () => {
  const r = await callTool("add_note", { submitted_by: "Test", about: "conflict:sudan", text: "The area outline looks out of date." }, { path: `/mcp/${ENV.WRITE_KEY}` });
  assert.equal(r.body.result.isError, undefined);
  const item = JSON.parse(Buffer.from(JSON.parse(calls.find((c) => c.init.method === "PUT").init.body).content, "base64").toString("utf8"));
  assert.deepEqual(item, { type: "note", submitted_by: "Test", about: "conflict:sudan", text: "The area outline looks out of date." });
});

test("add_conflict_update builds the inbox shape", async () => {
  await callTool("add_conflict_update", {
    submitted_by: "Test", conflict: "sudan", date: "2026-12-17",
    title: "Fighting reported near El Fasher",
    summary: "The RSF said it repelled an attack. The army said it took two villages. Neither could be confirmed.",
    disputed: true,
    accounts: [{ side: "rsf", who: "RSF", claim: "Repelled it.", source_id: "aj-1217" }],
    sources: [
      { id: "aj-1217", name: "Al Jazeera", origin: "Qatari state-funded broadcaster", date: "2026-12-17", title: "Fighting", url: "https://www.aljazeera.com/x" },
      { id: "suna-1217", name: "SUNA", origin: "Sudanese state news agency", side: "saf", date: "2026-12-17", title: "Army", url: "https://suna-sd.net/x" },
    ],
  }, KEY);
  const item = JSON.parse(Buffer.from(JSON.parse(calls.find((c) => c.init.method === "PUT").init.body).content, "base64").toString("utf8"));
  assert.equal(item.type, "conflict_update");
  assert.equal(item.update.disputed, true);
  assert.equal(item.sources[0].side, null, "independent sources get side null");
  assert.equal(item.update.places, undefined, "no empty places list");
});

test("bad input is caught before anything is sent", async () => {
  const r = await callTool("add_story", { ...STORY, sources: [{ name: "AP", url: "http://apnews.com/x" }] }, KEY);
  assert.equal(r.body.result.isError, true);
  assert.equal(calls.filter((c) => c.init.method === "PUT").length, 0);
});

test("check_submission reports waiting, rejected and accepted", async () => {
  const file = "2026-12-17-story-x-abc123.json";
  github[`data/inbox/${file}`] = "{}";
  assert.equal(result(await callTool("check_submission", { file }, KEY)).status, "waiting");
  delete github[`data/inbox/${file}`];
  github[`data/inbox/rejected/${file}`] = JSON.stringify({ reasons: ["no sources"] });
  const rejected = result(await callTool("check_submission", { file }, KEY));
  assert.equal(rejected.status, "rejected");
  assert.deepEqual(rejected.reasons, ["no sources"]);
  delete github[`data/inbox/rejected/${file}`];
  assert.equal(result(await callTool("check_submission", { file }, KEY)).status, "accepted");
  const sneaky = await callTool("check_submission", { file: "../../settings.json" }, KEY);
  assert.equal(sneaky.body.result.isError, true);
});

test("other addresses get a short answer", async () => {
  const home = await worker.fetch(new Request("https://worker.test/"), ENV);
  assert.match(await home.text(), /Orbitwire MCP server/);
  const other = await worker.fetch(new Request("https://worker.test/admin"), ENV);
  assert.equal(other.status, 404);
});

test("helpers", () => {
  assert.ok(sameKey("abc", "abc"));
  assert.ok(!sameKey("abd", "abc"));
  assert.ok(!sameKey("abcd", "abc"));
  assert.ok(!sameKey("", "abc"));
  assert.ok(!sameKey("abc", undefined));
  assert.match(inboxFileName("conflict_update", "Sudan: Ünïcode & spaces!", new Date("2026-12-17T00:00:00Z")), /^2026-12-17-conflict-update-sudan-unicode-spaces-[a-f0-9]{6}\.json$/);
});

// ---------- the live update timer ----------

// Fakes GitHub's Actions API: the latest run (or none), and whether a
// dispatch is allowed. Returns the list of requests made.
function fakeActions({ latest = null, runsStatus = 200, dispatchStatus = 204 } = {}) {
  const seen = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    seen.push({ url, init });
    const base = `https://api.github.com/repos/${ENV.GITHUB_REPO}/actions/workflows/live-update.yml/`;
    if (url.startsWith(base + "runs?")) {
      if (runsStatus !== 200) return Response.json({ message: "Resource not accessible by personal access token" }, { status: runsStatus });
      return Response.json({ workflow_runs: latest ? [latest] : [] });
    }
    if (url === base + "dispatches" && init.method === "POST") {
      if (dispatchStatus !== 204) return Response.json({ message: "Resource not accessible by personal access token" }, { status: dispatchStatus });
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  return seen;
}

// Runs the Worker's scheduled handler and returns what it logged.
async function runTimer(env = ENV) {
  const logs = [];
  const waits = [];
  const { log, error } = console;
  console.log = (m) => logs.push(m);
  console.error = (m) => logs.push(m);
  try {
    await worker.scheduled({ cron: "12,42 * * * *" }, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  } finally {
    console.log = log;
    console.error = error;
  }
  return logs;
}

const dispatches = (seen) => seen.filter((c) => c.url.endsWith("/dispatches"));

test("the timer starts the live update when no run is recent", async () => {
  const seen = fakeActions({ latest: { created_at: new Date(Date.now() - 50 * 60000).toISOString(), event: "schedule", status: "completed" } });
  const logs = await runTimer();
  assert.equal(dispatches(seen).length, 1);
  assert.deepEqual(JSON.parse(dispatches(seen)[0].init.body), { ref: "main" });
  assert.equal(dispatches(seen)[0].init.headers.authorization, "Bearer test-token");
  assert.match(logs[0], /started live-update\.yml on main/);
});

test("the timer skips when a run started in the last 20 minutes", async () => {
  const seen = fakeActions({ latest: { created_at: new Date(Date.now() - 5 * 60000).toISOString(), event: "schedule", status: "in_progress" } });
  const logs = await runTimer();
  assert.equal(dispatches(seen).length, 0);
  assert.match(logs[0], /skipped, a run started 5 minutes ago/);
});

test("the timer still starts a run if it can't read recent runs", async () => {
  const seen = fakeActions({ runsStatus: 403 });
  const logs = await runTimer();
  assert.equal(dispatches(seen).length, 1);
  assert.match(logs[0], /couldn't read recent runs: 403/);
});

test("the timer logs a clear failure without the token", async () => {
  fakeActions({ dispatchStatus: 403 });
  const logs = await runTimer();
  assert.match(logs[0], /Live update timer failed: GitHub didn't start .*403.*Actions: Read and write/);
  assert.ok(!logs[0].includes("test-token"));
  const noToken = await runTimer({ ...ENV, GITHUB_TOKEN: "" });
  assert.match(noToken[0], /no GITHUB_TOKEN secret/);
});
