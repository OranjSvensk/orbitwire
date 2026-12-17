// Builds the Markets tab: the big "Market pulse" chart, today's moves and
// a card for every symbol in the ticker. The AI pass's parts (markets
// brief, picks and tracker) are in ai.js.
// Everything here is for learning, never a buy or sell call.

import { el, scrollBehavior } from "./dom.js";
import { formatChange, formatDate, formatPrice } from "./format.js";
import { sourceLine } from "./ai.js";
import { sparkline, drawOnScroll, createPulseChart, moversChart } from "./charts.js";
import { helpTerm, termForLabel } from "./market-help.js";

function direction(change) {
  return change < 0 ? "down" : "up";
}

// The symbols to show, in ticker order, each with its settings entry.
// Reads the older "watchlist" too, so forks made before the ticker still work.
export function tickerEntries(marketSettings = {}) {
  const entries = [...(marketSettings.ticker || [])];
  for (const symbol of marketSettings.watchlist || []) {
    if (!entries.some((e) => e.symbol === symbol)) entries.push({ symbol, group: "Watchlist" });
  }
  return entries;
}

// Headlines that name a company, from the news sections in settings
// (markets.news_categories). Case matters, so "Apple" matches the company
// and not "apple pie".
function newsFor(entry, stories, categories) {
  const words = entry.news_words || [];
  if (!words.length) return [];
  const patterns = words.map((w) => new RegExp(`(^|[^\\w])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`));
  return stories
    .filter((s) => !categories.length || categories.includes(s.category))
    .filter((s) => patterns.some((p) => p.test(s.title)))
    .slice(0, 2);
}

function stockCard(entry, stock, headlines, { why, link, mentions, onChart, onOpenStory, onShowLink }) {
  const symbol = entry.symbol;
  if (!stock) {
    return el("article", { class: "card stock" },
      el("h3", { class: "stock-symbol" }, symbol),
      el("p", { class: "stock-waiting" }, "Waiting for data. It shows up after the next live update."),
    );
  }

  const dir = direction(stock.change);
  const chart = sparkline(stock.history, dir);
  drawOnScroll(chart);

  return el("article", { class: "card stock", "aria-labelledby": `stock-${symbol}` },
    el("button", { type: "button", class: "stock-top", onclick: () => onChart(symbol), "aria-describedby": `stock-${symbol}-hint` },
      el("span", { class: "stock-id" },
        el("span", { class: "stock-symbol", id: `stock-${symbol}` }, symbol),
        el("span", { class: "stock-name" }, entry.about || stock.name || ""),
      ),
      el("span", { class: "stock-numbers" },
        el("span", { class: "stock-price" }, formatPrice(stock.price)),
        el("span", { class: `stock-change is-${dir}` }, formatChange(stock.change, stock.change_pct)),
      ),
    ),
    el("span", { class: "visually-hidden", id: `stock-${symbol}-hint` }, "Opens the big chart"),
    chart,
    headlines.length > 0 && el("div", { class: "stock-news" },
      el("span", { class: "badge" }, "In the news"),
      headlines.map((story) => el("button", { type: "button", class: "link-button", onclick: () => onOpenStory(story.id) }, story.title)),
    ),
    why && el("div", { class: "stock-why" },
      el("span", { class: "badge badge-quiet" }, "Why it moved"),
      el("p", {}, why.text),
      sourceLine(why.sources),
    ),
    link && el("div", { class: "stock-why stock-link" },
      el("span", { class: "badge badge-quiet" }, "Likely moved by"),
      el("p", {}, link.link.story.title),
      onShowLink && el("button", { type: "button", class: "link-button", onclick: () => onShowLink(symbol) },
        `See ${link.link.story.place} on the globe`),
    ),
    mentions.length > 0 && el("details", {},
      el("summary", {}, `Past picks (${mentions.length})`),
      el("ul", { class: "sources" }, mentions.map((m) => el("li", {}, `${formatDate(m.date)}: ${m.note}`))),
    ),
  );
}

// Returns { select(symbol) } so the ticker can open a symbol's chart.
// why: Map of symbol -> { text, sources } from the AI pass.
// mentionsFor(symbol): earlier picks of that symbol, newest first.
// links: Map of symbol -> the story that likely moved it (js/market-links.js).
export function renderMarkets(refs, { marketSettings, markets, stories, timeZone, why = new Map(), links = new Map(), mentionsFor = () => [], onOpenStory, onShowLink }) {
  const entries = tickerEntries(marketSettings);
  const bySymbol = new Map((markets.stocks || []).map((s) => [s.symbol, s]));
  const priced = entries.filter((e) => bySymbol.has(e.symbol));
  const categories = marketSettings.news_categories || [];

  // ----- Market pulse: chips to pick a symbol, and the big chart -----
  const pulse = createPulseChart(refs.pulse, { timeZone });
  const chips = new Map();
  refs.pulseChips.replaceChildren(
    ...priced.map((entry) => {
      const chip = el("button", { type: "button", class: "chip", "aria-pressed": "false", onclick: () => select(entry.symbol) }, entry.symbol);
      chips.set(entry.symbol, chip);
      return el("li", {}, chip);
    }),
  );

  function select(symbol, { scroll = false } = {}) {
    const stock = bySymbol.get(symbol);
    if (!stock) return;
    pulse.show(stock, entries.find((e) => e.symbol === symbol));
    for (const [s, chip] of chips) chip.setAttribute("aria-pressed", String(s === symbol));
    // Slide the chip row so the chosen chip shows, without moving the page.
    const chip = chips.get(symbol);
    if (chip) refs.pulseChips.scrollTo({ left: chip.offsetLeft - refs.pulseChips.offsetLeft - 16, behavior: scrollBehavior() });
    if (scroll) refs.pulse.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  }
  const onChart = (symbol) => select(symbol, { scroll: true });

  refs.pulseSection.hidden = priced.length === 0;
  if (priced.length) select(priced[0].symbol);

  // ----- Today's moves -----
  moversChart(refs.movers, priced.map((e) => bySymbol.get(e.symbol)), onChart);

  // ----- A card for every symbol, grouped like the settings file -----
  const groups = [];
  for (const entry of entries) {
    const label = entry.group || "More";
    let group = groups.find((g) => g.label === label);
    if (!group) groups.push((group = { label, entries: [] }));
    group.entries.push(entry);
  }
  refs.grid.replaceChildren(
    ...groups.map((group) =>
      el("section", { class: "stock-group" },
        el("h3", { class: "stock-group-title" },
          termForLabel(group.label) ? helpTerm(termForLabel(group.label), group.label) : group.label),
        el("div", { class: "stock-grid" },
          group.entries.map((entry) =>
            stockCard(entry, bySymbol.get(entry.symbol), newsFor(entry, stories, categories), {
              // An older file may still hold a plain-text note from before the AI pass had its own files.
              why: why.get(entry.symbol) || (bySymbol.get(entry.symbol)?.why_it_moved ? { text: bySymbol.get(entry.symbol).why_it_moved } : null),
              link: links.get(entry.symbol),
              mentions: mentionsFor(entry.symbol),
              onChart,
              onOpenStory,
              onShowLink,
            }))),
      ),
    ),
  );

  return { bySymbol, select: (symbol) => select(symbol, { scroll: true }), priced: priced.map((e) => ({ ...bySymbol.get(e.symbol), name: e.name || bySymbol.get(e.symbol).name })) };
}
