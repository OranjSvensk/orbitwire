// The market ticker: a strip of symbols that scrolls along under the header,
// like the ones on finance sites. Tap a symbol to see its chart.
//
// The strip holds the list twice, side by side, and slides left by exactly
// one list's width before starting over, so the loop has no visible seam.
// It stops while you point at it or tab into it, and the pause button
// stops it for good. With "reduce motion" on, it doesn't move at all and
// you swipe it sideways instead.

import { el } from "./dom.js";
import { formatPrice } from "./format.js";

const SPEED = 40; // pixels per second, however many symbols there are

function tickerItem(item, onSelect, isCopy) {
  const dir = item.change < 0 ? "down" : "up";
  const arrow = item.change < 0 ? "▼" : item.change > 0 ? "▲" : "■";
  const pct = typeof item.change_pct === "number" ? `${Math.abs(item.change_pct).toFixed(2)}%` : "";
  return el("li", {},
    el("button", {
      type: "button",
      tabindex: isCopy ? "-1" : null,
      title: item.name || item.symbol,
      "aria-label": `${item.symbol}, ${formatPrice(item.price)}, ${item.change < 0 ? "down" : "up"} ${pct}. Show chart.`,
      onclick: () => onSelect(item.symbol),
    },
      el("span", { class: "ticker-symbol" }, item.symbol),
      el("span", { class: "ticker-price" }, formatPrice(item.price)),
      el("span", { class: `ticker-change is-${dir}` }, el("span", { "aria-hidden": "true" }, arrow), ` ${pct}`),
    ),
  );
}

export function renderTicker(root, { items, onSelect }) {
  if (!items.length) {
    root.hidden = true;
    return;
  }
  const track = root.querySelector(".ticker-track");
  const list = (isCopy) =>
    el("ul", { class: "ticker-list", "aria-hidden": isCopy ? "true" : null },
      items.map((item) => tickerItem(item, onSelect, isCopy)));
  track.replaceChildren(list(false), list(true));
  root.hidden = false;

  // Set the loop's length from the list's width, so it always moves at SPEED.
  const setDuration = () => {
    const width = track.firstElementChild.getBoundingClientRect().width;
    if (width) track.style.setProperty("--ticker-duration", `${(width / SPEED).toFixed(1)}s`);
  };
  setDuration();
  // When fresh data rebuilds the strip, stop watching the old list.
  if (root._sizeWatcher) root._sizeWatcher.disconnect();
  root._sizeWatcher = new ResizeObserver(setDuration);
  root._sizeWatcher.observe(track.firstElementChild);

  const pause = root.querySelector(".ticker-pause");
  pause.onclick = () => {
    const paused = root.classList.toggle("is-paused");
    pause.setAttribute("aria-pressed", String(paused));
    pause.setAttribute("aria-label", paused ? "Play the ticker" : "Pause the ticker");
  };
}
