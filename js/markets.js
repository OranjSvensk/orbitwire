// Builds the Markets tab: watchlist stock cards, today's
// "Worth a closer look" picks, and the picks tracker.
// Everything here is for learning, never a buy or sell call.

import { el } from "./dom.js";
import { formatChange, formatDate, formatPrice } from "./format.js";
import { sparkline, drawOnScroll } from "./charts.js";

function direction(change) {
  return change < 0 ? "down" : "up";
}

function stockCard(symbol, stock) {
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
    el("div", { class: "stock-top" },
      el("div", {},
        el("h3", { class: "stock-symbol", id: `stock-${symbol}` }, symbol),
        el("p", { class: "stock-name" }, stock.name || ""),
      ),
      el("div", {},
        el("p", { class: "stock-price" }, formatPrice(stock.price)),
        el("p", { class: `stock-change is-${dir}` }, formatChange(stock.change, stock.change_pct)),
      ),
    ),
    chart,
    stock.why_it_moved && el("p", { class: "stock-why" }, stock.why_it_moved),
    mentions.length > 0 && el("details", {},
      el("summary", {}, `Past mentions (${mentions.length})`),
      el("ul", { class: "sources" }, mentions.map((m) => el("li", {}, `${formatDate(m.date)}: ${m.note}`))),
    ),
  );
}

export function renderMarkets({ grid, picksToday, picksTable }, { watchlist, markets, picks }) {
  // Look stocks up by symbol, then show them in the order of the watchlist.
  const bySymbol = new Map((markets.stocks || []).map((s) => [s.symbol, s]));
  grid.replaceChildren(...watchlist.map((symbol) => stockCard(symbol, bySymbol.get(symbol))));

  const today = markets.worth_a_closer_look || [];
  picksToday.replaceChildren(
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
  picksTable.querySelector("tbody").replaceChildren(
    ...(rows.length ? rows : [el("tr", {}, el("td", { colspan: "4", class: "muted" }, "No picks tracked yet."))]),
  );
}
