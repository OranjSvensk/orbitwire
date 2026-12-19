// The Tech tab: today's tech briefing from the AI pass, then the latest
// tech stories as cards.
//
// The stories come from two places, merged the same way as the News tab's:
//   - the live layer's RSS feeds for the sections marked "tab": "tech" in
//     settings.json (data/news.json), and
//   - stories agents send through the inbox with category "tech", like
//     Gemini through the MCP server (data/contributed/stories.json). Those
//     only get here after the inbox check (real sources, no advice).
// The briefing is the "tech" part of data/ai/today.json. Every part has an
// empty state, so a fresh fork with no AI pass and no agents still works.

import { el } from "./dom.js";
import { freshness, sourceLine } from "./ai.js";
import { storyCard } from "./news.js";

const ALL = "all";
const AGENTS = "agents";

// The AI pass's short tech briefing: a headline and a few sourced points.
export function renderTechBrief(container, { day, timeZone }) {
  const tech = day?.tech;
  if (!tech || !(tech.points || []).length) {
    container.replaceChildren(
      el("div", { class: "card ai-card is-empty" },
        el("p", { class: "ai-kicker" }, "Today in tech"),
        el("p", { class: "muted" }, "No tech briefing yet. The AI pass writes one each morning: the day's biggest tech stories, each with its sources."),
      ),
    );
    return;
  }
  container.replaceChildren(
    el("article", { class: "card ai-card" },
      el("p", { class: "ai-kicker" }, "Today in tech"),
      tech.headline && el("h2", { class: "ai-headline" }, tech.headline),
      freshness(day, timeZone, "briefing"),
      el("ul", { class: "ai-points tech-points" },
        tech.points.map((point) =>
          el("li", {},
            el("p", {}, point.text),
            sourceLine(point.sources)))),
    ),
  );
}

// Builds the Tech tab's story cards. Returns { apply } so a refresh keeps
// the filter that's picked.
// onDrawn(stories) runs after each draw, for the "New" badges (js/seen.js).
export function createTechStories(bar, list, { onDrawn } = {}) {
  let filter = ALL;
  let shown = { stories: [], timeZone: undefined };

  function draw() {
    const { stories, timeZone } = shown;
    const fromAgents = stories.filter((s) => s.contributed_by);
    // The "Added by agents" chip only shows once an agent has added a story.
    if (!fromAgents.length) filter = ALL;
    const chip = (id, label, count) => el("li", {},
      el("button", { type: "button", class: "chip", "aria-pressed": String(filter === id), onclick: () => { filter = id; draw(); } },
        label, el("span", { class: "chip-count" }, String(count))));
    bar.replaceChildren(
      el("ul", { class: "chip-row", "aria-label": "Show" },
        chip(ALL, "All", stories.length),
        fromAgents.length > 0 && chip(AGENTS, "Added by agents", fromAgents.length),
      ),
    );
    bar.hidden = stories.length === 0;

    const picked = filter === AGENTS ? fromAgents : stories;
    list.replaceChildren(
      picked.length
        ? el("div", { class: "cards" }, picked.map((s) => storyCard(s, timeZone)))
        : el("p", { class: "muted" }, "No tech stories yet. They arrive with the next live update, and when an agent's story passes the inbox check."),
    );
    onDrawn?.(picked);
  }

  return {
    apply(stories, timeZone) {
      // Newest first, the same as the News tab.
      shown = {
        stories: [...stories].sort((a, b) => (b.published_at || "").localeCompare(a.published_at || "")),
        timeZone,
      };
      draw();
    },
  };
}
