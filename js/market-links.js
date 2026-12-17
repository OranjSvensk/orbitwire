// News-to-market links: when a ticker stock jumps or drops and reporters
// tied the move to a story, a chip under the globe draws a line from the
// stock to that story's pin.
//
// The links come from the daily AI pass (markets.links in
// data/ai/today.json). Each one says "likely moved by", never more: a
// stock moves for many reasons at once, and this is for learning, not
// advice.

import { el, svg, reducedMotion } from "./dom.js";
import { formatChange } from "./format.js";
import { safeUrl, sourceLine } from "./ai.js";

// Today's links, each with the id of the pin it points at.
export function marketLinks(day) {
  return (day?.markets?.links || [])
    .filter((link) => link.story && typeof link.story.lat === "number" && (link.moves || []).length)
    .map((link, i) => ({ ...link, pinId: `link:${i}` }));
}

// The globe pins for the links' stories.
export function linkPins(links) {
  return links.map((link) => ({
    id: link.pinId,
    label: link.story.title,
    place: link.story.place,
    lat: link.story.lat,
    lon: link.story.lon,
    url: safeUrl(link.story.url),
    note: `Likely moved ${link.moves.map((m) => m.symbol).join(" and ")}${link.story.source ? ` · ${link.story.source}` : ""}`,
  }));
}

// symbol -> { link, move }, for the stock cards on the Markets tab.
export function linksBySymbol(links) {
  const map = new Map();
  for (const link of links) for (const move of link.moves) map.set(move.symbol, { link, move });
  return map;
}

// Builds the chip row in `container`. locate(pinId) turns the globe to the
// pin and opens its panel; pointOf(pinId) gives the pin's screen spot.
// Returns { show(symbol), destroy() }.
export function renderMarketLinks(container, { links, bySymbol, globeCard, locate, pointOf }) {
  if (!links.length) {
    container.hidden = true;
    container.replaceChildren();
    return { show() {}, destroy() {} };
  }

  const caption = el("div", { class: "market-link-caption", "aria-live": "polite" });
  const chips = new Map();
  const row = el("ul", { class: "chip-row market-link-chips", "aria-label": "Market moves and the stories that likely moved them" });
  for (const link of links) {
    for (const move of link.moves) {
      const stock = bySymbol.get(move.symbol);
      const dir = !stock?.change ? "flat" : stock.change > 0 ? "up" : "down";
      const chip = el("button", { type: "button", class: "chip market-link-chip", "aria-pressed": "false", onclick: () => show(move.symbol) },
        move.symbol,
        stock && el("span", { class: `stock-change is-${dir}` }, formatChange(stock.change, stock.change_pct)),
      );
      chips.set(move.symbol, { chip, link, move });
      row.append(el("li", {}, chip));
    }
  }

  // The line is drawn in an SVG laid over the whole globe card.
  const overlay = svg("svg", { class: "market-link-overlay", "aria-hidden": "true" });
  globeCard.append(overlay);
  let current = null;
  let timer = null;
  let panelWatch = null;

  function clearLine() {
    overlay.replaceChildren();
    if (timer !== null) clearTimeout(timer);
    timer = null;
    panelWatch?.disconnect();
    panelWatch = null;
  }

  function drawLine(chip, pinId) {
    clearLine();
    const point = pointOf(pinId);
    if (!point || !point.visible) return;
    const box = globeCard.getBoundingClientRect();
    const from = chip.getBoundingClientRect();
    const x1 = from.left + from.width / 2 - box.left;
    const y1 = from.top - box.top;
    const x2 = point.x - box.left;
    const y2 = point.y - box.top;
    // A gentle curve that bows to one side, ending in a dot on the pin.
    const mx = (x1 + x2) / 2 + (y1 - y2) * 0.18;
    const my = (y1 + y2) / 2;
    overlay.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
    const path = svg("path", { class: "market-link-line", d: `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}` });
    overlay.append(path, svg("circle", { class: "market-link-end", cx: x2.toFixed(1), cy: y2.toFixed(1), r: 5 }));
    if (!reducedMotion.matches) {
      const length = path.getTotalLength?.() || 0;
      path.style.strokeDasharray = `${length}`;
      path.style.strokeDashoffset = `${length}`;
      path.getBoundingClientRect(); // start the drawing from the beginning
      path.classList.add("is-drawing");
      path.style.strokeDashoffset = "0";
    }
    // The line goes when the story panel closes or the globe is moved.
    const panel = globeCard.querySelector(".globe-panel");
    if (panel) {
      panelWatch = new MutationObserver(() => { if (panel.hidden) unselect(); });
      panelWatch.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
    }
  }

  function unselect() {
    clearLine();
    if (current) chips.get(current).chip.setAttribute("aria-pressed", "false");
    current = null;
  }

  function show(symbol) {
    const entry = chips.get(symbol);
    if (!entry) return;
    if (current) chips.get(current).chip.setAttribute("aria-pressed", "false");
    current = symbol;
    entry.chip.setAttribute("aria-pressed", "true");
    caption.replaceChildren(
      ...[
        el("p", {}, el("strong", {}, `${symbol}: `), entry.move.text),
        sourceLine(entry.link.sources),
      ].filter(Boolean),
    );
    clearLine();
    Promise.resolve(locate(entry.link.pinId)).then(() => {
      // Wait for the globe to finish turning (it turns at once in Calm motion).
      timer = setTimeout(() => drawLine(entry.chip, entry.link.pinId), reducedMotion.matches ? 50 : 1050);
    });
  }

  const onGlobeDown = () => unselect();
  const globe = globeCard.querySelector(".globe");
  globe?.addEventListener("pointerdown", onGlobeDown);
  window.addEventListener("resize", unselect);

  container.replaceChildren(
    el("p", { class: "market-link-title" }, "Market moves on the globe", el("span", { class: "muted" }, " · likely causes, not certain ones")),
    row,
    caption,
  );
  container.hidden = false;

  return {
    show,
    destroy() {
      unselect();
      overlay.remove();
      globe?.removeEventListener("pointerdown", onGlobeDown);
      window.removeEventListener("resize", unselect);
    },
  };
}
