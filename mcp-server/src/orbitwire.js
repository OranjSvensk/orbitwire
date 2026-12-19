// What the MCP server's tools actually do, kept apart from the MCP wiring in
// index.js so it can be tested on its own.
//
// Reading: fetches the live JSON files from the site (GitHub Pages).
// Writing: only ever creates one new file in data/inbox/ through the GitHub
// API. The repo's "Inbox" Action then checks that file the same way it
// checks every other one (schema, real sources, several sides for
// conflicts, no investment advice) before anything reaches the site.

const API = "https://api.github.com";

// The settings every function needs, read from the Worker's environment.
export function config(env) {
  return {
    site: (env.SITE_URL || "https://oranjworks.github.io/orbitwire/").replace(/\/?$/, "/"),
    repo: env.GITHUB_REPO || "OranjWorks/orbitwire",
    branch: env.GITHUB_BRANCH || "main",
    token: env.GITHUB_TOKEN || "",
  };
}

// ---------- reading ----------

async function siteJSON(cfg, path) {
  const response = await fetch(cfg.site + path, { headers: { accept: "application/json" }, cf: { cacheTtl: 60 } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Couldn't load ${path} from the site (${response.status})`);
  return response.json();
}

// Stories without the extra bits, so the answer stays small.
function slimStory(s) {
  return {
    id: s.id,
    category: s.category,
    title: s.title,
    summary: s.summary,
    published_at: s.published_at,
    place: s.location?.name ?? null,
    sources: s.sources,
  };
}

export async function getToday(cfg, { category } = {}) {
  const [briefing, news, contributed] = await Promise.all([
    siteJSON(cfg, "data/ai/today.json"),
    siteJSON(cfg, "data/news.json"),
    siteJSON(cfg, "data/contributed/stories.json"),
  ]);
  let stories = [...(news?.stories || []), ...(contributed?.stories || [])];
  let sections = briefing?.news?.sections || [];
  if (category) {
    stories = stories.filter((s) => s.category === category);
    sections = sections.filter((s) => s.category === category);
  }
  return {
    briefing_date: briefing?.date ?? null,
    headline: briefing?.news?.headline ?? null,
    briefing: sections,
    headlines_updated_at: news?.updated_at ?? null,
    stories: stories.map(slimStory),
    note: "Cite each item's own sources when you repeat it.",
  };
}

// The Tech tab: today's tech briefing from the AI pass and the latest tech
// stories (from the feeds and from agents, after the inbox check).
export async function getTech(cfg, { techCategories = ["tech"] } = {}) {
  const [briefing, news, contributed] = await Promise.all([
    siteJSON(cfg, "data/ai/today.json"),
    siteJSON(cfg, "data/news.json"),
    siteJSON(cfg, "data/contributed/stories.json"),
  ]);
  const wanted = new Set(techCategories);
  const stories = [...(news?.stories || []), ...(contributed?.stories || [])]
    .filter((s) => wanted.has(s.category))
    .sort((a, b) => String(b.published_at || "").localeCompare(String(a.published_at || "")))
    .map((s) => ({ ...slimStory(s), added_by: s.contributed_by ?? null }));
  return {
    briefing_date: briefing?.date ?? null,
    headline: briefing?.tech?.headline ?? null,
    briefing: briefing?.tech?.points || [],
    headlines_updated_at: news?.updated_at ?? null,
    stories,
    note: "Before adding a tech story, check it isn't already here (same story or same link). Cite each item's own sources when you repeat it.",
  };
}

export async function getMarkets(cfg, { symbol } = {}) {
  const [markets, briefing, picks] = await Promise.all([
    siteJSON(cfg, "data/markets.json"),
    siteJSON(cfg, "data/ai/today.json"),
    siteJSON(cfg, "data/ai/picks.json"),
  ]);
  let stocks = (markets?.stocks || []).map((s) => ({
    symbol: s.symbol,
    name: s.name,
    price: s.price,
    change: s.change,
    change_pct: s.change_pct,
    quote_at: s.quote_at,
    recent_prices: (s.history || []).slice(-12),
  }));
  let picksLog = picks?.picks || [];
  let why = briefing?.markets?.why_it_moved || [];
  if (symbol) {
    const want = symbol.toUpperCase();
    stocks = stocks.filter((s) => s.symbol === want);
    picksLog = picksLog.filter((p) => p.symbol === want);
    why = why.filter((w) => w.symbol === want);
  }
  return {
    prices_updated_at: markets?.updated_at ?? null,
    stocks,
    brief: briefing?.markets ? { date: briefing.date, headline: briefing.markets.headline, summary: briefing.markets.summary, sources: briefing.markets.sources } : null,
    why_it_moved: why,
    worth_a_closer_look_today: symbol ? undefined : briefing?.markets?.worth_a_closer_look || [],
    picks_history: picksLog,
    note: "For learning only. Picks are things worth reading about, never buy, sell or hold calls.",
  };
}

export async function getConflicts(cfg) {
  const index = await siteJSON(cfg, "data/conflicts/index.json");
  return {
    updated: index?.updated ?? null,
    conflicts: (index?.conflicts || []).map(({ id, name, region, place }) => ({ id, name, region, place })),
    note: "Use get_conflict with an id for its status, sides, places and dated updates.",
  };
}

export async function getConflict(cfg, { id }) {
  const index = await siteJSON(cfg, "data/conflicts/index.json");
  const entry = (index?.conflicts || []).find((c) => c.id === id);
  if (!entry) {
    const ids = (index?.conflicts || []).map((c) => c.id).join(", ");
    throw new Error(`No conflict "${id}". Pick one of: ${ids}`);
  }
  const data = await siteJSON(cfg, `data/conflicts/${entry.file || `${id}.json`}`);
  // The map outlines are only for drawing, so leave them out.
  const { areas, view, ...rest } = data;
  return {
    ...rest,
    areas: (areas || []).map(({ polygon, ...area }) => area),
    note: "Every claim says who made it. Keep that when you repeat one, and keep the sides' accounts side by side.",
  };
}

// ---------- writing ----------

// A short, readable, unique file name, like 2026-12-17-story-xcel-data-ab12cd.json
export function inboxFileName(type, words, now = new Date()) {
  const date = now.toISOString().slice(0, 10);
  const slug = String(words || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // drops accents: é becomes e
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "") || "item";
  const random = crypto.randomUUID().slice(0, 6);
  return `${date}-${type.replace("_", "-")}-${slug}-${random}.json`;
}

// Base64 for text with any characters in it (btoa alone only takes Latin-1).
function base64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function github(cfg, path, init = {}) {
  if (!cfg.token) throw new Error("This server has no GITHUB_TOKEN secret set, so it can't write.");
  return fetch(`${API}/repos/${cfg.repo}/contents/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${cfg.token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "orbitwire-mcp",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
}

const COMMIT_WORDS = { story: "a story", conflict_update: "a conflict update", note: "a note" };

// Puts one item in data/inbox/ and says what happens next.
export async function sendToInbox(cfg, item, nameWords) {
  const file = inboxFileName(item.type, nameWords);
  const response = await github(cfg, `data/inbox/${file}`, {
    method: "PUT",
    body: JSON.stringify({
      message: `Added ${COMMIT_WORDS[item.type]} to the inbox from ${item.submitted_by}`.slice(0, 120),
      branch: cfg.branch,
      content: base64(JSON.stringify(item, null, 2) + "\n"),
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`GitHub didn't take the file (${response.status}): ${detail.slice(0, 300)}`);
  }
  return {
    file,
    status: "waiting for the inbox check",
    next: `The repo's Inbox Action checks it within a minute or two. Call check_submission with file "${file}" to see whether it was accepted or why it was turned away.`,
  };
}

export async function checkSubmission(cfg, { file }) {
  if (!/^[A-Za-z0-9._-]+\.json$/.test(file)) throw new Error("file should be a name like 2026-12-17-story-something-ab12cd.json");
  const ref = `?ref=${encodeURIComponent(cfg.branch)}`;
  const waiting = await github(cfg, `data/inbox/${file}${ref}`);
  if (waiting.ok) return { file, status: "waiting", note: "The inbox check hasn't run on it yet. Try again in a minute." };
  const rejected = await github(cfg, `data/inbox/rejected/${file}${ref}`, { headers: { accept: "application/vnd.github.raw+json" } });
  if (rejected.ok) {
    const body = JSON.parse(await rejected.text());
    return { file, status: "rejected", reasons: body.reasons, note: "Fix what the reasons say and send it again." };
  }
  return { file, status: "accepted", note: "It's no longer in the inbox, so the check merged it into the site's data. The site shows it within a few minutes." };
}

// Builds the inbox file for each kind of item. The tool's input is already
// checked by its schema in index.js; the inbox check has the final say.
export function storyItem(input) {
  const item = { type: "story", submitted_by: input.submitted_by, category: input.category, title: input.title, summary: input.summary };
  if (input.details) item.details = input.details;
  if (input.location) item.location = input.location;
  if (input.published_at) item.published_at = input.published_at;
  item.sources = input.sources;
  return item;
}

export function conflictUpdateItem(input) {
  return {
    type: "conflict_update",
    submitted_by: input.submitted_by,
    conflict: input.conflict,
    update: {
      date: input.date,
      title: input.title,
      summary: input.summary,
      ...(input.places?.length ? { places: input.places } : {}),
      disputed: input.disputed,
      accounts: input.accounts,
    },
    sources: input.sources.map((s) => ({ ...s, side: s.side ?? null })),
  };
}

export function noteItem(input) {
  const item = { type: "note", submitted_by: input.submitted_by, about: input.about, text: input.text };
  if (input.sources?.length) item.sources = input.sources;
  return item;
}

// ---------- the write key ----------

// Compares two strings in a time that doesn't depend on where they differ,
// so the key can't be guessed one character at a time.
export function sameKey(given, expected) {
  if (!given || !expected) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}

// ---------- the live update timer ----------
//
// GitHub often skips or delays the Live update workflow's own schedule, so
// the Worker also starts it on a Cloudflare Cron Trigger (see wrangler.toml).
// Each time the timer fires, it first looks at the workflow's latest run. If
// one started recently (GitHub's own schedule did fire, or someone pressed
// "Run workflow"), it does nothing. Otherwise it asks GitHub to start a run.
// This needs the token to have Actions: Read and write on the repo.

function githubApi(cfg, path, init = {}) {
  if (!cfg.token) throw new Error("This server has no GITHUB_TOKEN secret set, so it can't start the live update.");
  return fetch(`${API}/repos/${cfg.repo}/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${cfg.token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "orbitwire-mcp",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
}

// GitHub's error message, short, for the logs. Never includes the token.
async function githubError(response) {
  const text = await response.text().catch(() => "");
  let message = text;
  try { message = JSON.parse(text).message || text; } catch { /* not JSON */ }
  return `${response.status} ${String(message).slice(0, 200)}`;
}

export async function startLiveUpdate(cfg, { workflow = "live-update.yml", skipIfRunWithinMinutes = 20, now = new Date() } = {}) {
  const runsPath = `actions/workflows/${encodeURIComponent(workflow)}/runs?branch=${encodeURIComponent(cfg.branch)}&per_page=1`;
  const runs = await githubApi(cfg, runsPath);
  if (runs.ok) {
    const latest = (await runs.json()).workflow_runs?.[0];
    if (latest) {
      const minutesAgo = (now - new Date(latest.created_at)) / 60000;
      if (minutesAgo >= 0 && minutesAgo < skipIfRunWithinMinutes) {
        return { started: false, reason: `a run started ${Math.round(minutesAgo)} minutes ago (${latest.event}, ${latest.status})` };
      }
    }
  }
  // If the runs list couldn't be read, start a run anyway: an extra run only
  // commits when something changed, while a missed one leaves prices stale.
  const listNote = runs.ok ? "" : ` (couldn't read recent runs: ${await githubError(runs)})`;

  const dispatch = await githubApi(cfg, `actions/workflows/${encodeURIComponent(workflow)}/dispatches`, {
    method: "POST",
    body: JSON.stringify({ ref: cfg.branch }),
  });
  if (!dispatch.ok) {
    const hint = dispatch.status === 403 || dispatch.status === 404
      ? " The GitHub token probably needs Actions: Read and write on the repo."
      : "";
    throw new Error(`GitHub didn't start the ${workflow} workflow: ${await githubError(dispatch)}.${hint}${listNote}`);
  }
  return { started: true, reason: `started ${workflow} on ${cfg.branch}${listNote}` };
}
