// Orbitwire's starting point. It runs once the page loads:
//   1. turn on the dark mode switch and the tabs
//   2. load settings.json and the data files
//   3. build the ticker and the News and Markets tabs from them

import { el } from "./dom.js";
import { loadJSON, loadOptional } from "./data.js";
import { initTheme } from "./theme.js";
import { initTabs } from "./tabs.js";
import { formatTime } from "./format.js";
import { createGlobe } from "./globe.js";
import { createLocalMap } from "./local-map.js";
import { renderNews, storyPins, openStory } from "./news.js";
import { renderMarkets } from "./markets.js";
import { renderTicker } from "./ticker.js";

const $ = (id) => document.getElementById(id);

initTheme($("theme-toggle"));
const tabs = initTabs();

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

  // The globe loads three.js in the background, so don't wait for it.
  const globeReady = createGlobe($("globe"), { pins, center, onSelect: openStory, placesList: $("globe-places") });
  createLocalMap($("local-map"), {
    places: settings.local_places || [],
    pins: pins.filter((p) => p.local),
    onSelect: openStory,
  });
  $("local-caption").textContent = settings.region?.name ? `Local · ${settings.region.name}` : "Local";
  renderNews($("story-groups"), {
    stories,
    categories: settings.news?.categories || [],
    timeZone,
    onLocate: (id) => globeReady.then((globe) => globe.locate(id)),
  });

  // Markets tab
  $("markets-sample").hidden = !markets.sample;
  $("markets-summary").textContent = markets.summary || "";
  const newestQuote = (markets.stocks || []).map((s) => s.quote_at).filter(Boolean).sort().pop();
  $("prices-note").textContent = newestQuote
    ? `Prices from Finnhub as of ${formatTime(newestQuote, timeZone)}. For learning only, not advice.`
    : "";
  const marketsView = renderMarkets(
    {
      pulseSection: $("pulse-section"),
      pulse: $("pulse"),
      pulseChips: $("pulse-chips"),
      movers: $("movers"),
      grid: $("stock-groups"),
      picksToday: $("picks-today"),
      picksTable: $("picks-table"),
    },
    {
      marketSettings: settings.markets || {},
      markets,
      picks,
      stories,
      timeZone,
      onOpenStory: (id) => {
        tabs.select("news");
        openStory(id);
      },
    },
  );

  // Ticker: tapping a symbol opens its chart on the Markets tab.
  renderTicker($("ticker"), {
    items: marketsView.priced,
    onSelect: (symbol) => {
      tabs.select("markets");
      marketsView.select(symbol);
    },
  });
}

start().catch((error) => {
  console.error(error);
  $("main").prepend(
    el("p", { class: "sample-banner" },
      "Orbitwire couldn't load its data. If you opened index.html straight from your files, run a small local server instead (see the README)."),
  );
});
