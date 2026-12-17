// Orbitwire's starting point. It runs once the page loads:
//   1. turn on the dark mode switch and the tabs
//   2. load settings.json and the data files
//   3. build the ticker and the News, Markets and Archive tabs from them
//   4. keep checking for fresh data while the page is open (refresh.js)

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
import { renderBriefing, renderMarketsBrief, renderPicksToday, renderTracker, whyItMoved, pastMentions } from "./ai.js";
import { renderArchive } from "./archive.js";
import { watchForUpdates } from "./refresh.js";

const $ = (id) => document.getElementById(id);

initTheme($("theme-toggle"));
const tabs = initTabs();

// Loads everything at the same time instead of one after another.
async function loadAll() {
  const [settings, news, markets, aiDay, picksLog, archiveIndex] = await Promise.all([
    loadJSON("settings.json"),
    loadOptional("data/news.json", { stories: [] }),
    loadOptional("data/markets.json", { stocks: [] }),
    // Written by the AI pass. A fresh fork won't have these yet.
    loadOptional("data/ai/today.json", null),
    loadOptional("data/ai/picks.json", { picks: [] }),
    loadOptional("data/archive/index.json", { days: [], weekly_reports: [] }),
  ]);
  return { settings, news, markets, aiDay, picksLog, archiveIndex };
}

let globeReady = null; // the globe that's on screen, once it has loaded

// Builds (or rebuilds) every part of the page from one set of data.
function render({ settings, news, markets, aiDay, picksLog, archiveIndex }) {
  const timeZone = settings.site?.timezone;

  // Header
  if (settings.site?.tagline) $("tagline").textContent = settings.site.tagline;
  const newest = [news.updated_at, markets.updated_at].filter(Boolean).sort().pop();
  $("updated").textContent = newest ? `Updated ${formatTime(newest, timeZone)}` : "";

  // News tab
  $("news-sample").hidden = !news.sample;
  renderBriefing($("news-briefing"), { day: aiDay, timeZone });
  const stories = news.stories || [];
  const pins = storyPins(stories);
  const center = settings.region?.center || { lat: 20, lon: 0 };

  // The globe loads three.js in the background, so don't wait for it.
  // On a refresh, the old globe is cleared away first.
  const oldGlobe = globeReady;
  globeReady = (oldGlobe ? oldGlobe.then((globe) => globe.destroy()).catch(() => {}) : Promise.resolve())
    .then(() => createGlobe($("globe"), { pins, center, onSelect: openStory, placesList: $("globe-places") }));
  const locate = (id) => globeReady.then((globe) => globe.locate(id));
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
    onLocate: locate,
  });

  // Markets tab
  $("markets-sample").hidden = !markets.sample;
  renderMarketsBrief($("markets-brief"), { day: aiDay, timeZone });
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
    },
    {
      marketSettings: settings.markets || {},
      markets,
      stories,
      timeZone,
      why: whyItMoved(aiDay),
      mentionsFor: (symbol) => pastMentions(picksLog, symbol),
      onOpenStory: (id) => {
        tabs.select("news");
        openStory(id);
      },
    },
  );

  renderPicksToday($("picks-today"), { day: aiDay });
  renderTracker($("picks-table"), { log: picksLog, bySymbol: marketsView.bySymbol });

  // Archive tab
  renderArchive(
    { weekly: $("archive-weekly"), days: $("archive-days") },
    { index: archiveIndex, timeZone, bySymbol: marketsView.bySymbol },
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

async function start() {
  let shown = await loadAll();
  render(shown);

  watchForUpdates({
    load: loadAll,
    shown: () => shown,
    apply: (fresh) => {
      shown = fresh;
      render(fresh);
    },
    notice: $("refresh-notice"),
  });
}

start().catch((error) => {
  console.error(error);
  $("main").prepend(
    el("p", { class: "sample-banner" },
      "Orbitwire couldn't load its data. If you opened index.html straight from your files, run a small local server instead (see the README)."),
  );
});
