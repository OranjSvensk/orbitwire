// Mini charts ("sparklines") for the stock cards.
// Each line starts hidden and draws itself the first time it scrolls into view.

import { svg } from "./dom.js";

const W = 200;
const H = 48;

export function sparkline(values, direction) {
  const chart = svg("svg", { class: `spark ${direction === "down" ? "is-down" : "is-up"}`, viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
  if (!Array.isArray(values) || values.length < 2) return chart;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const points = values.map((v, i) => [
    (i / (values.length - 1)) * W,
    H - 4 - ((v - min) / range) * (H - 8),   // 4 units of breathing room top and bottom
  ]);
  const line = points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");

  chart.append(
    svg("path", { class: "spark-area", d: `${line}L${W},${H}L0,${H}Z` }),
    // pathLength="1" makes the whole line count as length 1, so the CSS can
    // hide it with a dash offset of 1 and draw it by sliding that to 0.
    svg("path", { class: "spark-line", d: line, pathLength: "1" }),
  );
  return chart;
}

// Watches charts and draws each one when it comes on screen.
const drawObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) {
      entry.target.classList.add("is-drawn");
      drawObserver.unobserve(entry.target);
    }
  }
}, { threshold: 0.6 });

export function drawOnScroll(chart) {
  drawObserver.observe(chart);
}
