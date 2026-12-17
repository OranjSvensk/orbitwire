// The map for one conflict on the Conflicts tab.
//
// It's a flat SVG map built from three things:
//   - the country outlines in data/conflicts/basemaps/<id>.json
//   - rough areas of control from the conflict's data file, each cut to
//     the shape of one or more countries so they never spill over a border
//   - places (cities, contested towns, strikes) as markers you can tap
//
// You can zoom with the + and − buttons, a double tap, a pinch on a phone,
// or a trackpad pinch on a computer, and drag the map once you've zoomed.
// Markers and labels stay the same size on screen at any zoom.

import { svg, el, reducedMotion } from "./dom.js";

const WIDTH = 1000;      // the map's own units; the screen size doesn't matter
const MAX_ZOOM = 8;
let uid = 0;             // keeps clip-path ids unique if two maps exist

export function createConflictMap(container, { conflict, basemap, onPlace }) {
  const id = `cmap${++uid}`;
  const [west, south, east, north] = conflict.view.bbox;
  const cosLat = Math.cos(((south + north) / 2) * Math.PI / 180);
  const scale = WIDTH / ((east - west) * cosLat);
  const HEIGHT = (north - south) * scale;
  const project = (lon, lat) => [(lon - west) * cosLat * scale, (north - lat) * scale];
  const parties = new Map(conflict.parties.map((p) => [p.id, p]));

  const ringPath = (ring) =>
    ring.map(([lon, lat], i) => {
      const [x, y] = project(lon, lat);
      return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join("") + "Z";
  const countryPath = (country) => country.rings.map(ringPath).join("");

  // Countries named in any area's "clip" list are the conflict's own, and
  // get a slightly stronger fill.
  const focus = new Set(conflict.areas.flatMap((a) => a.clip || []));
  const countries = basemap.countries;

  const root = svg("svg", {
    class: "cmap",
    viewBox: `0 0 ${WIDTH} ${HEIGHT.toFixed(1)}`,
    role: "img",
    "aria-label": `Map of the ${conflict.name}. The places on it are also listed below the map.`,
  });
  const defs = svg("defs");
  const viewLayer = svg("g");
  root.append(defs, viewLayer);

  viewLayer.append(svg("rect", { class: "cmap-sea", x: -WIDTH, y: -HEIGHT, width: WIDTH * 3, height: HEIGHT * 3 }));
  viewLayer.append(svg("g", {},
    countries.map((c) => svg("path", { class: focus.has(c.name) ? "cmap-land is-focus" : "cmap-land", d: countryPath(c) })),
  ));

  // ----- Areas of control -----
  const areaLayer = svg("g", { class: "cmap-areas" });
  conflict.areas.forEach((area, i) => {
    const party = parties.get(area.party);
    const color = party?.color || "neutral";
    let clipAttr = null;
    const clipShapes = countries.filter((c) => (area.clip || []).includes(c.name));
    if (clipShapes.length) {
      const clipId = `${id}-clip-${i}`;
      defs.append(svg("clipPath", { id: clipId }, clipShapes.map((c) => svg("path", { d: countryPath(c) }))));
      clipAttr = `url(#${clipId})`;
    }
    areaLayer.append(svg("g", { "clip-path": clipAttr },
      svg("path", { class: `cmap-area side-${color}`, d: ringPath(area.polygon) }, svg("title", {}, area.label)),
    ));
  });
  viewLayer.append(areaLayer);

  // Borders go on top of the areas so they stay visible.
  viewLayer.append(svg("g", { class: "cmap-borders" }, countries.map((c) => svg("path", { d: countryPath(c) }))));

  // ----- Places -----
  const placeLayer = svg("g", { class: "cmap-places" });
  const markers = conflict.places.map((place) => {
    const [x, y] = project(place.lon, place.lat);
    const shape = place.kind === "contested"
      ? svg("rect", { class: "cmap-mark", x: -5, y: -5, width: 10, height: 10, transform: "rotate(45)" })
      : place.kind === "strike"
        ? svg("path", { class: "cmap-mark", d: "M0,-7L2,-2L7,-2L3,1.5L4.5,7L0,3.5L-4.5,7L-3,1.5L-7,-2L-2,-2Z" })
        : svg("circle", { class: "cmap-mark", r: 5 });
    const label = svg("text", { class: "cmap-label", x: 9, y: 4 }, place.name);
    const node = svg("g", {
      class: `cmap-place kind-${place.kind || "city"}`,
      tabindex: "0",
      role: "button",
      "aria-label": `${place.name}. ${kindName(place.kind)}.`,
    }, svg("circle", { class: "cmap-hit", r: 16 }), shape, label);
    node.addEventListener("click", () => { if (!moved) select(place.name, { announce: true }); });
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(place.name, { announce: true }); }
    });
    placeLayer.append(node);
    return { place, node, label, x, y };
  });
  viewLayer.append(placeLayer);

  // ----- Zoom buttons -----
  const zoomIn = el("button", { type: "button", class: "cmap-btn", "aria-label": "Zoom in", onclick: () => zoomBy(1.8) }, "+");
  const zoomOut = el("button", { type: "button", class: "cmap-btn", "aria-label": "Zoom out", onclick: () => zoomBy(1 / 1.8) }, "−");
  const reset = el("button", { type: "button", class: "cmap-btn", "aria-label": "Show the whole map", onclick: () => animateTo(WIDTH / 2, HEIGHT / 2, 1) }, "⤢");
  container.replaceChildren(root, el("div", { class: "cmap-controls" }, zoomIn, zoomOut, reset));

  // ----- View state: the centre of the view and how far we're zoomed -----
  let cx = WIDTH / 2;
  let cy = HEIGHT / 2;
  let zoom = 1;
  let selected = null;
  let moved = false;

  function clamp() {
    zoom = Math.max(1, Math.min(MAX_ZOOM, zoom));
    const halfW = WIDTH / zoom / 2;
    const halfH = HEIGHT / zoom / 2;
    cx = Math.max(halfW, Math.min(WIDTH - halfW, cx));
    cy = Math.max(halfH, Math.min(HEIGHT - halfH, cy));
  }

  function apply() {
    clamp();
    const w = WIDTH / zoom;
    const h = HEIGHT / zoom;
    root.setAttribute("viewBox", `${(cx - w / 2).toFixed(2)} ${(cy - h / 2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
    root.style.touchAction = zoom > 1.01 ? "none" : "pan-y";
    zoomOut.disabled = zoom <= 1.01;
    zoomIn.disabled = zoom >= MAX_ZOOM - 0.01;
    placeMarkers();
  }

  // Keep markers a fixed size on screen, and hide labels that would overlap.
  function placeMarkers() {
    const ctm = root.getScreenCTM();
    if (!ctm || !ctm.a) return;
    const k = 1 / ctm.a;                       // map units per screen pixel
    const taken = [];
    const order = [...markers].sort((a, b) => priority(b) - priority(a));
    for (const m of order) {
      m.node.setAttribute("transform", `translate(${m.x.toFixed(1)} ${m.y.toFixed(1)}) scale(${k.toFixed(4)})`);
      // A rough label box in screen pixels.
      const sx = m.x / k;
      const sy = m.y / k;
      const box = [sx - 8, sy - 10, sx + 14 + m.place.name.length * 6.6, sy + 10];
      const clash = taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
      const show = m.place.name === selected || !clash;
      m.label.style.display = show ? "" : "none";
      if (show) taken.push(box);
    }
  }

  const priority = (m) => (m.place.name === selected ? 10 : 0) + ({ contested: 3, strike: 2, city: 1 }[m.place.kind] || 1);

  function zoomBy(factor, aroundX = cx, aroundY = cy) {
    const next = Math.max(1, Math.min(MAX_ZOOM, zoom * factor));
    // Keep the point under the finger (or the centre) where it is.
    cx = aroundX + (cx - aroundX) * (zoom / next);
    cy = aroundY + (cy - aroundY) * (zoom / next);
    zoom = next;
    apply();
  }

  let anim = null;
  function animateTo(x, y, z) {
    if (reducedMotion.matches) { cx = x; cy = y; zoom = z; apply(); return; }
    const from = { cx, cy, zoom };
    const start = performance.now();
    cancelAnimationFrame(anim);
    const step = (now) => {
      const t = Math.min(1, (now - start) / 450);
      const ease = 1 - Math.pow(1 - t, 3);
      cx = from.cx + (x - from.cx) * ease;
      cy = from.cy + (y - from.cy) * ease;
      zoom = from.zoom + (z - from.zoom) * ease;
      apply();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  // Screen point to map units.
  function toMap(clientX, clientY) {
    const ctm = root.getScreenCTM();
    if (!ctm) return [cx, cy];
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return [p.x, p.y];
  }

  // ----- Dragging and pinching -----
  const pointers = new Map();
  let pinch = null;
  let drag = null;

  root.addEventListener("pointerdown", (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      moved = false;
      drag = { x: event.clientX, y: event.clientY, cx, cy };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const [mx, my] = toMap((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom, mx, my };
      drag = null;
      moved = true;
    }
  });

  root.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const factor = Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist;
      const next = Math.max(1, Math.min(MAX_ZOOM, pinch.zoom * factor));
      cx = pinch.mx + (cx - pinch.mx) * (zoom / next);
      cy = pinch.my + (cy - pinch.my) * (zoom / next);
      zoom = next;
      apply();
    } else if (drag && zoom > 1.01) {
      const ctm = root.getScreenCTM();
      if (!ctm) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 5) {
        moved = true;
        if (!root.hasPointerCapture(event.pointerId)) root.setPointerCapture(event.pointerId);
      }
      if (moved) {
        cx = drag.cx - dx / ctm.a;
        cy = drag.cy - dy / ctm.d;
        apply();
      }
    }
  });

  const release = (event) => {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) drag = null;
  };
  root.addEventListener("pointerup", release);
  root.addEventListener("pointercancel", release);

  root.addEventListener("dblclick", (event) => {
    event.preventDefault();
    const [x, y] = toMap(event.clientX, event.clientY);
    zoomBy(2, x, y);
  });

  // A trackpad pinch arrives as a wheel event with ctrlKey set. Plain
  // scrolling is left alone so the page still scrolls past the map.
  root.addEventListener("wheel", (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const [x, y] = toMap(event.clientX, event.clientY);
    zoomBy(Math.exp(-event.deltaY / 120), x, y);
  }, { passive: false });

  // Markers depend on the map's size on screen, so redo them when it changes
  // (including when the tab first becomes visible).
  const resizeWatcher = new ResizeObserver(() => placeMarkers());
  resizeWatcher.observe(container);

  function select(name, { announce = false } = {}) {
    selected = name;
    for (const m of markers) m.node.classList.toggle("is-selected", m.place.name === name);
    placeMarkers();
    const match = markers.find((m) => m.place.name === name);
    if (match && announce && onPlace) onPlace(match.place);
  }

  apply();

  return {
    // Centre the map on a place, zoom in a little, and select it.
    focus(name) {
      const match = markers.find((m) => m.place.name === name);
      if (!match) return;
      select(name, { announce: true });
      animateTo(match.x, match.y, Math.max(zoom, 2.5));
    },
    select,
    destroy() {
      resizeWatcher.disconnect();
      cancelAnimationFrame(anim);
    },
  };
}

export function kindName(kind) {
  return { contested: "Contested or front line", strike: "Strike or attack", city: "City" }[kind] || "Place";
}
