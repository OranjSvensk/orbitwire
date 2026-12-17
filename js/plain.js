// "Plain words": a switch on the briefing that swaps each summary for a
// simpler version the AI pass wrote alongside it (news.headline_simple,
// points[].simple, markets.summary_simple), and turns harder words like
// "tariff" into dotted buttons that explain them (news.terms).
//
// The choice is saved on this device only, like the dark mode switch.

import { el } from "./dom.js";
import { setExtraTerms } from "./market-help.js";

const STORAGE_KEY = "orbitwire-plain";

export function plainOn() {
  try { return localStorage.getItem(STORAGE_KEY) === "on"; } catch { return false; }
}

export function setPlain(on) {
  try { localStorage.setItem(STORAGE_KEY, on ? "on" : "off"); } catch { /* private mode */ }
  document.dispatchEvent(new CustomEvent("plainchange", { detail: { on } }));
}

// True when today's file has simpler versions to switch to.
export function hasPlain(day) {
  const points = (day?.news?.sections || []).flatMap((section) => section.points || []);
  return points.some((point) => point.simple);
}

function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// news.terms → [{ key, term, meaning, match: [phrases to look for] }],
// registered with the help bubble.
export function newsTerms(day) {
  const terms = (day?.news?.terms || [])
    .filter((entry) => entry && entry.term && entry.meaning)
    .map((entry) => ({
      key: `news-${slug(entry.term)}`,
      term: entry.term,
      meaning: entry.meaning,
      match: [...new Set([...(entry.match || []), entry.term])].filter(Boolean),
    }));
  setExtraTerms(terms.map((t) => [t.key, t.term, t.meaning]));
  return terms;
}

// Text with the first mention of each term turned into a help button.
// Longer phrases win when two overlap.
export function withTerms(text, terms = []) {
  const lower = text.toLowerCase();
  const hits = [];
  for (const term of terms) {
    for (const phrase of [...term.match].sort((a, b) => b.length - a.length)) {
      const at = lower.indexOf(phrase.toLowerCase());
      if (at !== -1) { hits.push({ at, end: at + phrase.length, term }); break; }
    }
  }
  hits.sort((a, b) => a.at - b.at || b.end - a.end);
  const parts = [];
  let cursor = 0;
  for (const hit of hits) {
    if (hit.at < cursor) continue;
    if (hit.at > cursor) parts.push(text.slice(cursor, hit.at));
    parts.push(el("button", {
      type: "button",
      class: "help-term",
      "data-help": `term:${hit.term.key}`,
      "aria-expanded": "false",
    }, text.slice(hit.at, hit.end)));
    cursor = hit.end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

// The switch itself: a small pill with aria-pressed.
export function plainSwitch() {
  const button = el("button", {
    type: "button",
    class: "plain-switch",
    "aria-pressed": String(plainOn()),
    title: "Rewrites the briefing in simpler words and explains harder terms",
  }, "Plain words");
  button.addEventListener("click", () => setPlain(!plainOn()));
  return button;
}

// Re-run render() whenever the switch changes, without stacking
// listeners when the card is drawn again on refresh.
export function onPlainChange(container, render) {
  container._plainOff?.();
  const listener = () => render();
  document.addEventListener("plainchange", listener);
  container._plainOff = () => document.removeEventListener("plainchange", listener);
}
