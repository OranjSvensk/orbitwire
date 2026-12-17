// Orbitwire's starting point. It runs once the page loads:
//   1. turn on the dark mode switch and the tabs
//   2. load settings.json and the data files
//   3. build the News and Markets tabs from them

import { el } from "./dom.js";
import { loadJSON, loadOptional } from "./data.js";
import { initTheme } from "./theme.js";
import { initTabs } from "./tabs.js";
import { formatTime } from "./format.js";
import { createGlobe } from "./globe.js";
import { createLocalMap } from "./local-map.js";
import { renderNews, storyPins, openStory } from "./news.js";
import { renderMarkets } from "./markets.js";

const $ = (id) => document.getElementById(id);

initTheme($("theme-toggle"));
initTabs();

async function start() {
  // Load everything at the same time instead of one after another.
  const [settings, news, markets, picks] = await Promise.all([
    loadJSON("settings.json"),
    loadOptional("data/news.json", { stories: [] }),
    loadOptional("data/markets.json", { stocks: [] }),
    loadOptional("data/picks.json", { picks: [] }),
  ]);

  const timeZone = settings.site?.timezone;

  // Header
  if (settings.site?.tagline) $("tagline").textContent = settings.site.tagline;
  const newest = [news.updated_at, markets.updated_at].filter(Boolean).sort().pop();
  if (newest) $("updated").textContent = `Updated ${formatTime(newest, timeZone)}`;

  // News tab
  $("news-sample").hidden = !news.sample;
  $("news-summary").textContent = news.summary || "";
  const stories = news.stories || [];
  const pins = storyPins(stories);
  const center = settings.region?.center || { lat: 20, lon: 0 };

  createGlobe($("globe"), { pins, center, onSelect: openStory });
  createLocalMap($("local-map"), {
    places: settings.local_places || [],
    pins: pins.filter((p) => p.local),
    onSelect: openStory,
  });
  $("local-caption").textContent = settings.region?.name ? `Local · ${settings.region.name}` : "Local";
  renderNews($("story-groups"), { stories, categories: settings.news?.categories || [], timeZone });

  // Markets tab
  $("markets-sample").hidden = !markets.sample;
  $("markets-summary").textContent = markets.summary || "";
  renderMarkets(
    { grid: $("stock-grid"), picksToday: $("picks-today"), picksTable: $("picks-table") },
    { watchlist: settings.markets?.watchlist || [], markets, picks },
  );
}

start().catch((error) => {
  console.error(error);
  $("main").prepend(
    el("p", { class: "sample-banner" },
      "Orbitwire couldn't load its data. If you opened index.html straight from your files, run a small local server instead (see the README)."),
  );
});
