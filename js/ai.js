// The AI pass's parts of the page: today's briefing on the News tab, the
// markets brief, "why it moved" notes, today's "Worth a closer look" picks
// and the picks tracker on the Markets tab.
//
// The AI pass writes its own files (data/ai/today.json and
// data/ai/picks.json), so it never touches the files the live layer writes.
// Every part here has an empty state, so a fresh fork with no AI pass
// still works. Everything is for learning, never a buy or sell call.

import { el, phoneLayout } from "./dom.js";
import { formatChange, formatDate, formatPrice } from "./format.js";
import { createListen } from "./listen.js";
import { hasPlain, newsTerms, onPlainChange, plainOn, plainSwitch, withTerms } from "./plain.js";

// Only normal web links, so a data file can't add javascript: links.
export function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

// "Sources: NPR · BBC News", each one a link when it has one.
export function sourceLine(sources = []) {
  const list = sources.filter((s) => s && s.name);
  if (!list.length) return null;
  const items = [];
  list.forEach((source, i) => {
    if (i > 0) items.push(" · ");
    const url = source.url && safeUrl(source.url);
    items.push(url ? el("a", { href: url, target: "_blank", rel: "noopener" }, source.name) : source.name);
  });
  return el("p", { class: "ai-sources" }, list.length === 1 ? "Source: " : "Sources: ", items);
}

// Today's date where the reader's region is, as YYYY-MM-DD.
export function todayIn(timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// "Written Dec 17" note, which also says when the briefing is from an
// earlier day (the morning run hasn't happened yet, or was missed).
export function freshness(day, timeZone, what) {
  if (!day.date) return null;
  const stale = day.date !== todayIn(timeZone);
  return el("p", { class: `ai-when${stale ? " is-stale" : ""}` },
    stale
      ? `This ${what} is from ${formatDate(day.date)}. Today's arrives after the morning AI pass.`
      : `Written by the AI pass for ${formatDate(day.date)}.`);
}

// A list of { title, points: [{ text, sources }] } sections. The daily
// briefing and the weekly report share this shape. Each section opens
// with a tap (openFirst opens the first one to start with). With plain
// set, points show their simpler version, with terms explained.
export function sectionList(sections = [], { openFirst = false, plain = null, openAll = null } = {}) {
  return el("div", { class: "ai-sections" },
    sections.map((section, i) =>
      el("details", { class: "ai-section", open: openAll?.has(i) ?? (openFirst && i === 0) },
        el("summary", {},
          el("span", { class: "ai-section-title" }, section.title || section.category || "More"),
          el("span", { class: "ai-section-count" }, `${(section.points || []).length}`),
        ),
        el("ul", { class: "ai-points" },
          (section.points || []).map((point) =>
            el("li", {},
              el("p", { class: plain && point.simple ? "is-plain" : null },
                plain && point.simple ? withTerms(point.simple, plain) : point.text),
              sourceLine(point.sources)))),
      )),
  );
}

// ----- News tab -----

export function renderBriefing(container, { day, timeZone }) {
  const news = day?.news;
  if (!news || !(news.sections || []).length) {
    container._listenStop?.();
    container.replaceChildren(
      el("div", { class: "card ai-card is-empty" },
        el("p", { class: "ai-kicker" }, "Today's briefing"),
        el("p", { class: "muted" }, "No briefing yet. The AI pass writes one each morning, with a short summary for every region and its sources."),
      ),
    );
    return;
  }
  const canPlain = hasPlain(day);
  const terms = newsTerms(day);

  // What Listen reads: the headline, then the top point in each region,
  // or every point when full is true.
  function listenItems(full) {
    const plain = canPlain && plainOn();
    const list = [{
      text: (plain && news.headline_simple) || news.headline || "",
      label: "the headline",
      section: null,
      point: null,
    }];
    news.sections.forEach((section, s) => (section.points || []).forEach((point, p) => {
      if (!full && p > 0) return;
      const body = plain && point.simple ? point.simple : point.text;
      const title = section.title || "More";
      list.push({ text: p === 0 ? `${title}. ${body}` : body, label: title, section: s, point: p });
    }));
    return list.filter((item) => item.text);
  }
  const listen = createListen(container, listenItems);

  function draw() {
    const plain = canPlain && plainOn();
    // Keep the regions and sections the reader has open across a switch.
    const more = container.querySelector(".briefing-more");
    const opened = more && new Set([...container.querySelectorAll(".ai-section")]
      .flatMap((section, i) => (section.open ? [i] : [])));
    container.replaceChildren(
      el("article", { class: `card ai-card${plain ? " is-plain" : ""}` },
        el("div", { class: "ai-card-top" },
          el("p", { class: "ai-kicker" }, "Today's briefing"),
          canPlain && plainSwitch()),
        news.headline && el("h2", { class: "ai-headline" },
          plain && news.headline_simple ? news.headline_simple : news.headline),
        freshness(day, timeZone, "briefing"),
        listen?.controls,
        listen?.status,
        plain && el("p", { class: "plain-note" }, "Simpler words. Tap a dotted word to see what it means."),
        // On a phone the regions fold away behind one tap, so the briefing
        // stays a short card under the globe. On wider screens they show.
        el("details", { class: "briefing-more", open: more ? more.open : !phoneLayout.matches },
          el("summary", {}, `All ${news.sections.length} regions`),
          sectionList(news.sections, { plain: plain ? terms : null, openAll: opened }),
        ),
      ),
    );
    listen?.refresh();
  }
  draw();
  onPlainChange(container, draw);
}

// ----- Markets tab -----

export function renderMarketsBrief(container, { day, timeZone }) {
  const brief = day?.markets;
  if (!brief || !brief.summary) {
    container.replaceChildren(
      el("div", { class: "card ai-card is-empty" },
        el("p", { class: "ai-kicker" }, "Markets brief"),
        el("p", { class: "muted" }, "No markets brief yet. The AI pass writes one each morning: what moved, and why."),
      ),
    );
    return;
  }
  const terms = newsTerms(day);
  function draw() {
    const plain = Boolean(brief.summary_simple) && plainOn();
    container.replaceChildren(
      el("article", { class: `card ai-card${plain ? " is-plain" : ""}` },
        el("div", { class: "ai-card-top" },
          el("p", { class: "ai-kicker" }, "Markets brief"),
          brief.summary_simple && plainSwitch()),
        brief.headline && el("h2", { class: "ai-headline" }, brief.headline),
        freshness(day, timeZone, "brief"),
        el("p", { class: "ai-summary" }, plain ? withTerms(brief.summary_simple, terms) : brief.summary),
        sourceLine(brief.sources),
      ),
    );
  }
  draw();
  onPlainChange(container, draw);
}

// "Why it moved" notes by symbol, from today's AI file.
export function whyItMoved(day) {
  const notes = new Map();
  for (const note of day?.markets?.why_it_moved || []) {
    if (note.symbol && note.text) notes.set(note.symbol, note);
  }
  return notes;
}

// Earlier picks of a symbol, newest first, for "Past mentions" on its card.
export function pastMentions(log, symbol) {
  return (log.picks || [])
    .filter((p) => p.symbol === symbol)
    .map((p) => ({ date: p.date, note: p.reason }))
    .reverse();
}

function direction(change) {
  return change < 0 ? "down" : "up";
}

// One pick, with its reason, sources and the price when it was picked.
export function pickItem(pick, latest) {
  const now = latest?.price;
  const then = pick.price_when_picked;
  const change = typeof now === "number" && typeof then === "number" ? now - then : null;
  return el("li", { class: "pick" },
    el("div", { class: "pick-top" },
      el("span", { class: "pick-id" },
        el("strong", { class: "pick-symbol" }, pick.symbol),
        pick.name && el("span", { class: "muted" }, ` ${pick.name}`),
      ),
      typeof then === "number" && el("span", { class: "pick-price muted" }, `${formatPrice(then)} when picked`),
    ),
    el("p", { class: "pick-reason" }, pick.reason),
    change !== null && change !== 0 && el("p", { class: `pick-since is-${direction(change)}` },
      `Since then: ${formatChange(change, (change / then) * 100)}`),
    sourceLine(pick.sources),
  );
}

export function renderPicksToday(list, { day }) {
  const picks = day?.markets?.worth_a_closer_look || [];
  list.replaceChildren(
    ...(picks.length
      ? picks.map((p) => pickItem({ ...p, date: day.date }, null))
      : [el("li", { class: "muted is-empty" }, "No picks yet today. The AI pass adds a few each weekday morning, each with its reason and sources. They're things worth reading about, not tips to buy or sell.")]),
  );
}

// The tracker: every symbol ever picked, how its price has moved since
// its first pick, using the prices the live layer already collects.
export function renderTracker(table, { log, bySymbol }) {
  const bySym = new Map();
  for (const pick of log.picks || []) {
    const entry = bySym.get(pick.symbol);
    if (!entry) bySym.set(pick.symbol, { first: pick, last: pick, times: 1 });
    else {
      entry.last = pick;
      entry.times += 1;
    }
  }
  const rows = [...bySym.values()]
    .sort((a, b) => (a.last.date < b.last.date ? 1 : -1))
    .map(({ first, last, times }) => {
      const now = bySymbol.get(first.symbol)?.price;
      const then = first.price_when_picked;
      const has = typeof now === "number" && typeof then === "number" && then > 0;
      const change = has ? now - then : null;
      return el("tr", {},
        el("th", { scope: "row", title: last.reason }, el("strong", {}, first.symbol)),
        el("td", {}, formatDate(first.date)),
        el("td", {}, formatPrice(then)),
        el("td", {}, has ? formatPrice(now) : "—"),
        el("td", { class: has ? `is-${direction(change)}` : "muted" }, has ? formatChange(change, (change / then) * 100) : "No price yet"),
        el("td", {}, String(times)),
      );
    });
  table.querySelector("tbody").replaceChildren(
    ...(rows.length ? rows : [el("tr", {}, el("td", { colspan: "6", class: "muted" }, "No picks tracked yet. Each pick shows up here with how its price moved afterwards."))]),
  );
}
