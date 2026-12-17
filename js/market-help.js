// Plain-English help for the Markets tab.
//
// Tap a dotted-underlined word, or the "?" next to a symbol, and a short
// bubble explains it in one or two sentences. The same words are listed
// at the bottom of the Markets tab under "Market words".
//
// Everything here explains what a number means. None of it says whether
// to buy, sell or hold anything.

import { el } from "./dom.js";

export const TERMS = {
  price: ["Price", "What one share costs right now, in US dollars."],
  change: ["Change today", "How far the price has moved since yesterday's close, in dollars and as a percent. Green is up, red is down."],
  pct: ["% change", "The move as a share of yesterday's price. +2% means it's 2 dollars higher for every 100 it cost yesterday."],
  "prev-close": ["Previous close", "The last price when the market closed on the last trading day. Today's change is measured from it."],
  moves: ["Today's moves", "Each symbol's % change today, side by side, so you can see which moved most. Bigger bars mean bigger moves."],
  symbol: ["Symbol", "The short code a stock or fund trades under, like AAPL for Apple."],
  etf: ["ETF", "An exchange-traded fund: one share holds a basket of many stocks or bonds, and its price follows that basket."],
  index: ["Index", "A list of companies used to measure a part of the market, like the S&P 500. Funds that follow an index rise and fall with it."],
  sector: ["Sector", "A group of companies in the same line of business, like tech, banks or energy."],
  bond: ["Bond", "A loan to a government or company that pays interest. Bond prices usually fall when interest rates rise."],
  chart: ["The chart", "Each point is a price Orbitwire saved, about every 30 minutes while the market is open. The dotted line is the previous close."],
  "price-then": ["Price then", "The price on the day the AI pass first picked it as worth a closer look."],
  "since-then": ["Since then", "How the price has moved since it was first picked. It's a record of what happened, not a prediction."],
};

// Words the briefing explains when "Plain words" is on (news.terms in
// data/ai/today.json). Kept apart from TERMS so the Market words list
// stays about markets.
const extraTerms = new Map();

export function setExtraTerms(entries = []) {
  extraTerms.clear();
  for (const [key, label, meaning] of entries) extraTerms.set(key, [label, meaning]);
}

// The one-line description for a ticker symbol, from settings.json.
// A symbol can set its own with "help"; funds get one from their "about".
export function describeSymbol(entry = {}, stock = {}) {
  if (entry.help) return entry.help;
  const symbol = entry.symbol || stock.symbol;
  const name = entry.name || stock.name || symbol;
  if (entry.about) {
    const about = entry.about.charAt(0).toLowerCase() + entry.about.slice(1);
    return `${symbol} is a fund (an ETF) that ${about}. Its price rises and falls with what it follows.`;
  }
  return `${symbol} is the stock symbol for ${name}. Its price is what one share of ${name} costs.`;
}

// Words in a heading or label that open a bubble when tapped.
export function helpTerm(key, text) {
  return el("button", { type: "button", class: "help-term", "data-help": `term:${key}`, "aria-expanded": "false" }, text ?? TERMS[key][0]);
}

// The small "?" next to a symbol.
export function symbolHelp(symbol) {
  return el("button", {
    type: "button",
    class: "help-dot",
    "data-help": `symbol:${symbol}`,
    "aria-expanded": "false",
    "aria-label": `What is ${symbol}?`,
  }, "?");
}

// Section labels from settings.json that have a matching word.
export function termForLabel(label = "") {
  const words = label.toLowerCase();
  if (words.includes("index")) return "index";
  if (words.includes("sector")) return "sector";
  if (words.includes("bond")) return "bond";
  return null;
}

let symbols = new Map(); // symbol -> description

export function setSymbolHelp(entries, bySymbol) {
  symbols = new Map(entries.map((entry) => [entry.symbol, describeSymbol(entry, bySymbol.get(entry.symbol))]));
}

// The "Market words" list at the bottom of the Markets tab.
export function renderGlossary(container) {
  container.replaceChildren(
    el("details", { class: "card glossary" },
      el("summary", {}, "Market words, in plain English"),
      el("dl", {},
        Object.values(TERMS).flatMap(([word, meaning]) => [el("dt", {}, word), el("dd", {}, meaning)])),
      el("p", { class: "muted small" }, "These explain what the numbers mean. They're not advice to buy or sell anything."),
    ),
  );
}

// One bubble for the whole page, opened by any [data-help] button.
export function initMarketHelp() {
  const bubble = el("div", { class: "help-bubble", id: "help-bubble", role: "status", hidden: true });
  document.body.append(bubble);
  let opener = null;

  function close() {
    if (!opener) return;
    opener.setAttribute("aria-expanded", "false");
    opener = null;
    bubble.hidden = true;
  }

  function open(button) {
    const [kind, key] = button.dataset.help.split(":");
    const term = TERMS[key] || extraTerms.get(key);
    const text = kind === "symbol" ? symbols.get(key) : term && `${term[0]}: ${term[1]}`;
    if (!text) return;
    if (opener) opener.setAttribute("aria-expanded", "false");
    opener = button;
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-controls", "help-bubble");
    bubble.textContent = text;
    bubble.hidden = false;

    // Just under the word, kept inside the screen.
    const box = button.getBoundingClientRect();
    const width = Math.min(320, document.documentElement.clientWidth - 24);
    const left = Math.max(12, Math.min(box.left + box.width / 2 - width / 2, document.documentElement.clientWidth - width - 12));
    bubble.style.width = `${width}px`;
    bubble.style.left = `${left + window.scrollX}px`;
    bubble.style.top = `${box.bottom + window.scrollY + 8}px`;
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-help]");
    if (button) {
      event.preventDefault();
      event.stopPropagation();
      if (button === opener) close();
      else open(button);
    } else if (!bubble.contains(event.target)) {
      close();
    }
  }, true);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
  window.addEventListener("resize", close);
}
