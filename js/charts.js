// Charts for the Markets tab. Every one of them draws itself the first time
// it scrolls into view:
//   - sparkline(): the small line on each stock card
//   - createPulseChart(): the big chart at the top, for one symbol at a time,
//     that you can drag across to read each price
//   - moversChart(): today's moves as bars that grow out from the middle
//
// The drawing trick: a line gets pathLength="1", which makes its whole
// length count as 1. The CSS hides it with a dash offset of 1 and slides
// that to 0, so the line appears to draw from left to right.

import { el, svg } from "./dom.js";
import { formatChange, formatPrice, formatTime } from "./format.js";
import { helpTerm, symbolHelp } from "./market-help.js";

// Marks a chart as drawn the first time most of it is on screen.
const drawObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) {
      entry.target.classList.add("is-drawn");
      drawObserver.unobserve(entry.target);
    }
  }
}, { threshold: 0.5 });

export function drawOnScroll(chart) {
  drawObserver.observe(chart);
}

// Draws a chart again from the start, for when its data changes.
function redraw(chart) {
  if (!chart.classList.contains("is-drawn")) return; // not seen yet: it will draw on scroll
  chart.classList.remove("is-drawn");
  chart.getBoundingClientRect(); // makes the browser notice the class came off
  chart.classList.add("is-drawn");
}

// Turns prices into screen points inside a box.
function scale(values, width, height, pad, extra = []) {
  const all = [...values, ...extra];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const range = max - min || 1;
  const x = (i) => (values.length === 1 ? width / 2 : (i / (values.length - 1)) * width);
  const y = (v) => height - pad - ((v - min) / range) * (height - pad * 2);
  return { x, y, min, max };
}

function linePath(values, x, y) {
  return values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
}

// ----- Sparkline -----

const W = 200;
const H = 48;

export function sparkline(values, direction) {
  const chart = svg("svg", { class: `spark ${direction === "down" ? "is-down" : "is-up"}`, viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
  if (!Array.isArray(values) || values.length < 2) return chart;
  const { x, y } = scale(values, W, H, 4);
  const line = linePath(values, x, y);
  chart.append(
    svg("path", { class: "spark-area", d: `${line}L${W},${H}L0,${H}Z` }),
    svg("path", { class: "spark-line", d: line, pathLength: "1" }),
  );
  return chart;
}

// ----- The big "Market pulse" chart -----

let gradientCount = 0;

export function createPulseChart(root, { timeZone } = {}) {
  const gradientId = `pulse-fill-${++gradientCount}`;
  const symbol = el("h3", { class: "pulse-symbol" });
  const symbolInfo = symbolHelp("");
  const name = el("p", { class: "pulse-name" });
  const price = el("p", { class: "pulse-price" });
  const change = el("p", { class: "pulse-change" });
  const readout = el("p", { class: "pulse-readout", "aria-live": "polite" });

  const chart = svg("svg", { class: "pulse-svg", "aria-hidden": "true" },
    svg("defs", {},
      svg("linearGradient", { id: gradientId, x1: "0", y1: "0", x2: "0", y2: "1" },
        svg("stop", { offset: "0%", "stop-color": "currentColor", "stop-opacity": "0.28" }),
        svg("stop", { offset: "100%", "stop-color": "currentColor", "stop-opacity": "0" }),
      ),
    ),
  );
  const baseline = svg("line", { class: "pulse-baseline" });
  const area = svg("path", { class: "pulse-area", fill: `url(#${gradientId})` });
  const line = svg("path", { class: "pulse-line", pathLength: "1" });
  const end = svg("circle", { class: "pulse-end", r: 4 });
  chart.append(baseline, area, line, end);

  const cursor = el("div", { class: "pulse-cursor", hidden: true });
  const dot = el("div", { class: "pulse-dot", hidden: true });
  const high = el("span", { class: "pulse-label pulse-high" });
  const low = el("span", { class: "pulse-label pulse-low" });
  const baseLabel = el("span", { class: "pulse-label pulse-base" }, "Prev. close");
  const empty = el("p", { class: "pulse-empty", hidden: true }, "The chart fills in as new prices come in during market hours.");
  const plot = el("div", { class: "pulse-plot" }, chart, cursor, dot, high, low, baseLabel, empty);
  const foot = el("p", { class: "pulse-foot" });

  root.replaceChildren(
    el("div", { class: "pulse-head" },
      el("div", {}, el("div", { class: "pulse-title" }, symbol, symbolInfo), name),
      el("div", { class: "pulse-numbers" }, price, change),
    ),
    plot,
    readout,
    foot,
  );
  drawOnScroll(plot);

  let current = null;  // { stock, points: [{ value, at }] }
  let geometry = null; // screen positions for the current points

  function latestText() {
    return current ? "Drag across the chart to read each price." : "";
  }

  function layout() {
    if (!current) return;
    const width = plot.clientWidth;
    const height = plot.clientHeight;
    const values = current.points.map((p) => p.value);
    const prevClose = current.stock.price - current.stock.change;
    const hasBase = Number.isFinite(prevClose) && current.stock.change !== 0;
    const { x, y, min, max } = scale(values, width, height, 18, hasBase ? [prevClose] : []);
    chart.setAttribute("viewBox", `0 0 ${width} ${height}`);

    const enough = values.length >= 2;
    empty.hidden = enough;
    const d = enough ? linePath(values, x, y) : "";
    line.setAttribute("d", d);
    area.setAttribute("d", enough ? `${d}L${width},${height}L0,${height}Z` : "");
    end.setAttribute("cx", x(values.length - 1));
    end.setAttribute("cy", y(values[values.length - 1]));

    baseline.style.display = baseLabel.style.display = hasBase ? "" : "none";
    if (hasBase) {
      const by = y(prevClose);
      baseline.setAttribute("x1", 0);
      baseline.setAttribute("x2", width);
      baseline.setAttribute("y1", by);
      baseline.setAttribute("y2", by);
      baseLabel.style.top = `${by}px`;
    }
    high.textContent = formatPrice(max);
    low.textContent = formatPrice(min);
    geometry = { x, y };
  }

  function show(stock, entry = {}) {
    const values = stock.history && stock.history.length ? stock.history : [stock.price];
    const times = stock.history_at || [];
    current = {
      stock,
      points: values.map((value, i) => ({ value, at: times[i - (values.length - times.length)] ?? null })),
    };
    const dir = stock.change < 0 ? "down" : "up";
    root.classList.toggle("is-down", dir === "down");
    root.classList.toggle("is-up", dir === "up");
    symbol.textContent = stock.symbol;
    name.textContent = entry.about || stock.name || "";
    name.title = stock.name || "";
    price.textContent = formatPrice(stock.price);
    symbolInfo.dataset.help = `symbol:${stock.symbol}`;
    symbolInfo.setAttribute("aria-label", `What is ${stock.symbol}?`);
    // Tap the change for what it means.
    change.replaceChildren(helpTerm("change", `${formatChange(stock.change, stock.change_pct)} today`));
    change.className = `pulse-change is-${dir}`;
    readout.textContent = latestText();
    const first = current.points.find((p) => p.at);
    foot.textContent = first
      ? `${values.length} prices since ${formatTime(first.at, timeZone)}. Orbitwire adds one about every 30 minutes while the market is open.`
      : `${values.length} ${values.length === 1 ? "price" : "prices"} so far. Orbitwire adds one about every 30 minutes while the market is open.`;
    hideCursor();
    layout();
    redraw(plot);
  }

  // ----- Reading a price by dragging across the chart -----
  function readAt(clientX) {
    if (!current || !geometry || current.points.length < 2) return;
    const rect = plot.getBoundingClientRect();
    const n = current.points.length;
    const i = Math.max(0, Math.min(n - 1, Math.round(((clientX - rect.left) / rect.width) * (n - 1))));
    const point = current.points[i];
    const px = geometry.x(i);
    const py = geometry.y(point.value);
    cursor.hidden = dot.hidden = false;
    cursor.style.transform = `translateX(${px}px)`;
    dot.style.transform = `translate(${px}px, ${py}px)`;
    const when = point.at ? formatTime(point.at, timeZone) : "Previous close";
    readout.textContent = `${formatPrice(point.value)} · ${when}`;
    readout.classList.remove("is-idle");
  }
  function hideCursor() {
    cursor.hidden = dot.hidden = true;
    readout.textContent = latestText();
    readout.classList.add("is-idle");
  }
  plot.addEventListener("pointerdown", (e) => readAt(e.clientX));
  plot.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse" || e.buttons) readAt(e.clientX);
  });
  // A mouse reads while it hovers. A finger's last reading stays put.
  plot.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideCursor(); });
  plot.addEventListener("pointercancel", hideCursor);

  new ResizeObserver(layout).observe(plot);
  return { show };
}

// ----- Today's moves -----

export function moversChart(root, items, onSelect) {
  const sorted = [...items].filter((i) => typeof i.change_pct === "number").sort((a, b) => b.change_pct - a.change_pct);
  const biggest = Math.max(...sorted.map((i) => Math.abs(i.change_pct)), 0.01);
  root.replaceChildren(
    ...sorted.map((item, index) => {
      const dir = item.change_pct < 0 ? "down" : "up";
      const share = Math.abs(item.change_pct) / biggest; // 0 to 1
      return el("li", {},
        el("button", { type: "button", class: `mover is-${dir}`, onclick: () => onSelect(item.symbol), "aria-label": `${item.symbol} ${formatChange(item.change, item.change_pct)}. Show chart.` },
          el("span", { class: "mover-symbol" }, item.symbol),
          el("span", { class: "mover-track", "aria-hidden": "true" },
            el("span", { class: "mover-bar", style: `--share: ${share.toFixed(3)}; --i: ${index}` }),
          ),
          el("span", { class: "mover-pct" }, `${item.change_pct > 0 ? "+" : item.change_pct < 0 ? "−" : ""}${Math.abs(item.change_pct).toFixed(2)}%`),
        ),
      );
    }),
  );
  drawOnScroll(root);
}
