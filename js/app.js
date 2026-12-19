// Orbitwire's starting point. It runs once the page loads:
//   1. turn on the dark mode switch and the tabs
//   2. load settings.json and the data files
//   3. build the ticker and the News, Markets, Tech, Conflicts and Archive tabs from them
//   4. keep checking for fresh data while the page is open (refresh.js)

import { el } from "./dom.js";
import { loadJSON, loadOptional } from "./data.js";
import { initTheme } from "./theme.js";
import { initTabs } from "./tabs.js";
import { formatTime } from "./format.js";
import { createGlobe } from "./globe.js";
import { createLocalSatellite } from "./local-satellite.js";
import { renderLocalStrip } from "./local-strip.js";
import { renderNews, storyPins, openStory, tabOf } from "./news.js";
import { renderTechBrief, createTechStories } from "./tech.js";
import { renderMarkets, tickerEntries } from "./markets.js";
import { renderTicker } from "./ticker.js";
import { renderBriefing, renderMarketsBrief, renderPicksToday, renderTracker, whyItMoved, pastMentions } from "./ai.js";
import { renderArchive } from "./archive.js";
import { renderLens } from "./lens.js";
import { renderTimeline, pinsForDay } from "./timeline.js";
import { marketLinks, linkPins, linksBySymbol, renderMarketLinks } from "./market-links.js";
import { watchForUpdates } from "./refresh.js";
import { renderConflicts, conflictPins } from "./conflicts.js";
import { globeFirstOnPhones } from "./phone-layout.js";
import { createStoryFilter } from "./story-filter.js";
import { initInstall } from "./install.js";
import { initMotion } from "./motion.js";
import { markNewStories } from "./seen.js";
import { withContributed } from "./contributed.js";
import { initMarketHelp, setSymbolHelp, renderGlossary } from "./market-help.js";

const $ = (id) => document.getElementById(id);

initTheme($("theme-toggle"));
initMotion($("motion-toggle"));
initMarketHelp();
renderGlossary($("market-glossary"));
const tabs = initTabs();
initInstall({ installButton: $("install-button"), updated: $("updated") });
globeFirstOnPhones($("news-briefing"), document.querySelector("#panel-news .maps"));

// Loads everything at the same time instead of one after another.
async function loadAll() {
  const [settings, liveNews, contributed, markets, aiDay, picksLog, archiveIndex, conflictIndex, week, local] = await Promise.all([
    loadJSON("settings.json"),
    loadOptional("data/news.json", { stories: [] }),
    // Stories added through the inbox (see js/contributed.js).
    loadOptional("data/contributed/stories.json", { stories: [] }),
    loadOptional("data/markets.json", { stocks: [] }),
    // Written by the AI pass. A fresh fork won't have these yet.
    loadOptional("data/ai/today.json", null),
    loadOptional("data/ai/picks.json", { picks: [] }),
    loadOptional("data/archive/index.json", { days: [], weekly_reports: [] }),
    loadOptional("data/conflicts/index.json", { conflicts: [] }),
    // The last seven days, for the time slider under the globe.
    loadOptional("data/news-week.json", { days: [] }),
    // Weather, roads and weekend events for the local strip.
    loadOptional("data/local.json", null),
  ]);
  const news = withContributed(liveNews, contributed, settings);
  return { settings, news, markets, aiDay, picksLog, archiveIndex, conflictIndex, week, local };
}

let globeReady = null; // the globe that's on screen, once it has loaded
let timeline = null; // the time slider under the globe
let linkChips = null; // the market moves row under the globe
let globeNow = null; // the same globe as globeReady, once it's there
let localView = null; // the satellite view beside the globe
let storyFilter = null; // the News tab's search box and topic chips
let conflictsView = null; // the Conflicts tab, once it's built
let conflictsShown = ""; // the conflict list it was built from
let techStories = null; // the Tech tab's cards and filter

// Conflict pins on the globe open that conflict on the Conflicts tab;
// every other pin is a news story.
function openPin(id) {
  if (id.startsWith("conflict:")) {
    tabs.select("conflicts");
    conflictsView?.open(id.slice("conflict:".length));
  } else {
    openStory(id);
  }
}

// Builds (or rebuilds) every part of the page from one set of data.
function render({ settings, news, markets, aiDay, picksLog, archiveIndex, conflictIndex, week, local }) {
  const timeZone = settings.site?.timezone;

  // Header
  if (settings.site?.tagline) $("tagline").textContent = settings.site.tagline;
  const newest = [news.updated_at, markets.updated_at].filter(Boolean).sort().pop();
  $("updated").textContent = newest ? `Updated ${formatTime(newest, timeZone)}` : "";

  // News tab
  $("news-sample").hidden = !news.sample;
  renderBriefing($("news-briefing"), { day: aiDay, timeZone });
  renderLens($("news-lens"), { day: aiDay, timeZone });
  // Sections marked "tab": "tech" in settings.json go on the Tech tab, the
  // rest on the News tab.
  const allCategories = settings.news?.categories || [];
  const newsCategories = allCategories.filter((c) => tabOf(c) === "news");
  const techIds = new Set(allCategories.filter((c) => tabOf(c) === "tech").map((c) => c.id));
  const allStories = news.stories || [];
  const stories = allStories.filter((s) => !techIds.has(s.category));
  const pins = storyPins(stories);
  const center = settings.region?.center || { lat: 20, lon: 0 };

  // The globe loads three.js in the background, so don't wait for it.
  // On a refresh, the old globe is cleared away first.
  const links = marketLinks(aiDay);
  const livePins = [...pins, ...linkPins(links), ...conflictPins(conflictIndex)];
  const oldGlobe = globeReady;
  globeReady = (oldGlobe ? oldGlobe.then((globe) => globe.destroy()).catch(() => {}) : Promise.resolve())
    .then(() => createGlobe($("globe"), {
      pins: livePins,
      center,
      onSelect: openPin,
      placesList: $("globe-places"),
    }))
    .then((globe) => (globeNow = globe));

  // The time slider swaps the globe's pins for a past day's, and back.
  timeline?.destroy();
  timeline = renderTimeline($("globe-timeline"), {
    week,
    onDay: (date) => globeReady.then((globe) =>
      globe.setPins(date ? pinsForDay(week, date, conflictPins(conflictIndex)).pins : livePins)),
  });
  // Pointing at a story's pin always means today's globe.
  const locate = (id) => {
    timeline.reset();
    return globeReady.then((globe) => globe.locate(id));
  };
  localView?.destroy();
  localView = createLocalSatellite($("local-map"), {
    places: settings.local_places || [],
    pins: pins.filter((p) => p.local),
    onSelect: openStory,
    settings: settings.local?.satellite,
  });
  $("local-caption").textContent = settings.region?.name ? `Local · ${settings.region.name}` : "Local";
  renderLocalStrip($("local-strip"), { local, timeZone });
  renderNews($("story-groups"), {
    stories,
    categories: newsCategories,
    timeZone,
    onLocate: locate,
  });
  markNewStories(stories);
  storyFilter ??= createStoryFilter($("story-filter"), $("story-groups"), {
    topics: settings.news?.topics,
    categories: newsCategories,
  });
  storyFilter.apply();

  // Tech tab
  renderTechBrief($("tech-brief"), { day: aiDay, timeZone });
  techStories ??= createTechStories($("tech-filter"), $("tech-stories"), { onDrawn: markNewStories });
  techStories.apply(allStories.filter((s) => techIds.has(s.category)), timeZone);

  // Conflicts tab. It's only rebuilt when the conflict list itself changes,
  // so a refresh of the news doesn't jump you back to the first conflict.
  // "Show on the globe" jumps to News and points at the conflict's pin.
  const conflictKey = JSON.stringify(conflictIndex);
  if (conflictKey !== conflictsShown) {
    conflictsShown = conflictKey;
    conflictsView = renderConflicts($("conflicts"), {
      index: conflictIndex,
      onShowOnGlobe: (id) => {
        tabs.select("news");
        locate(`conflict:${id}`);
      },
    });
  }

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
      links: linksBySymbol(links),
      onShowLink: (symbol) => {
        tabs.select("news");
        linkChips?.show(symbol);
      },
      mentionsFor: (symbol) => pastMentions(picksLog, symbol),
      onOpenStory: (id) => {
        tabs.select("news");
        openStory(id);
      },
    },
  );

  setSymbolHelp(tickerEntries(settings.markets || {}), marketsView.bySymbol);

  // Market moves under the globe: a line from each stock to the story that
  // likely moved it. Built after the Markets tab so it can show live changes.
  linkChips?.destroy();
  linkChips = renderMarketLinks($("market-links"), {
    links,
    bySymbol: marketsView.bySymbol,
    globeCard: document.querySelector(".globe-card"),
    locate,
    pointOf: (id) => globeNow?.pointOf(id) ?? null,
  });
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
