// Builds the Markets tab: the big "Market pulse" chart, today's moves,
// a card for every symbol in the ticker, today's "Worth a closer look"
// picks and the picks tracker.
// Everything here is for learning, never a buy or sell call.

import { el } from "./dom.js";
import { formatChange, formatDate, formatPrice } from "./format.js";
import { sparkline, drawOnScroll, createPulseChart, moversChart } from "./charts.js";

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

function stockCard(entry, stock, headlines, { onChart, onOpenStory }) {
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
  const mentions = stock.past_mentions || [];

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
    stock.why_it_moved && el("p", { class: "stock-why" }, stock.why_it_moved),
    mentions.length > 0 && el("details", {},
      el("summary", {}, `Past mentions (${mentions.length})`),
      el("ul", { class: "sources" }, mentions.map((m) => el("li", {}, `${formatDate(m.date)}: ${m.note}`))),
    ),
  );
}

// Returns { select(symbol) } so the ticker can open a symbol's chart.
export function renderMarkets(refs, { marketSettings, markets, picks, stories, timeZone, onOpenStory }) {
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
    if (chip) refs.pulseChips.scrollTo({ left: chip.offsetLeft - refs.pulseChips.offsetLeft - 16, behavior: "smooth" });
    if (scroll) refs.pulse.scrollIntoView({ behavior: "smooth", block: "center" });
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
        el("h3", { class: "stock-group-title" }, group.label),
        el("div", { class: "stock-grid" },
          group.entries.map((entry) =>
            stockCard(entry, bySymbol.get(entry.symbol), newsFor(entry, stories, categories), { onChart, onOpenStory }))),
      ),
    ),
  );

  // ----- Picks -----
  const today = markets.worth_a_closer_look || [];
  refs.picksToday.replaceChildren(
    ...(today.length
      ? today.map((p) => el("li", {}, el("strong", {}, p.symbol), ` · ${formatDate(p.date)} · ${p.reason}`))
      : [el("li", { class: "muted" }, "No picks today.")]),
  );

  const rows = (picks.picks || []).map((p) => {
    const change = p.latest_price - p.price_when_picked;
    const pct = p.price_when_picked ? (change / p.price_when_picked) * 100 : null;
    return el("tr", {},
      el("td", {}, el("strong", {}, p.symbol)),
      el("td", {}, formatDate(p.first_picked)),
      el("td", { class: `is-${direction(change)}` }, formatChange(change, pct)),
      el("td", {}, String(p.times_picked ?? 1)),
    );
  });
  refs.picksTable.querySelector("tbody").replaceChildren(
    ...(rows.length ? rows : [el("tr", {}, el("td", { colspan: "4", class: "muted" }, "No picks tracked yet."))]),
  );

  return { select: (symbol) => select(symbol, { scroll: true }), priced: priced.map((e) => ({ ...bySymbol.get(e.symbol), name: e.name || bySymbol.get(e.symbol).name })) };
}
