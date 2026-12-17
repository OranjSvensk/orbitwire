// The News tab's globe.
//
// Phones and computers with WebGL get the real 3D globe (js/globe-3d.js,
// built with three.js). Anything else gets a lighter flat-drawn globe made
// with SVG, so the page always has a globe that works. Both show the same
// land, the same pins and the same panel, and both answer to the same
// controls: drag to spin, tap a pin to open its story.
//
// Add ?globe=flat to the page address to see the SVG globe on any device.

import { el, svg, reducedMotion, scrollBehavior } from "./dom.js";
import { loadLand } from "./land.js";

const RAD = Math.PI / 180;

// Stories that happen in the same place share one pin. Conflict pins
// (kind "conflict", from the Conflicts tab) get pins of their own.
// A pin can also carry a link (url, note) for stories that have no card
// on the page, like last week's on the time slider, and can be "quiet"
// (drawn faded) when nothing was logged for it that day.
export function groupPins(pins) {
  const groups = new Map();
  for (const pin of pins) {
    const kind = pin.kind || "story";
    const key = `${kind}|${pin.place}|${pin.lat.toFixed(2)}|${pin.lon.toFixed(2)}`;
    if (!groups.has(key)) groups.set(key, { key, kind, place: pin.place, lat: pin.lat, lon: pin.lon, quiet: true, stories: [] });
    const group = groups.get(key);
    group.quiet &&= Boolean(pin.quiet);
    group.stories.push({ id: pin.id, label: pin.label, url: pin.url, note: pin.note });
  }
  return [...groups.values()].sort((a, b) => b.stories.length - a.stories.length);
}

function supportsWebGL() {
  if (new URLSearchParams(location.search).get("globe") === "flat") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

// Builds the globe inside `container`, the place chips inside `placesList`,
// and returns { locate(storyId), pointOf(storyId), setPins(pins), destroy() }:
// locate lets a story card point at its pin, pointOf says where that pin is
// on screen, setPins swaps the pins (the time slider), and destroy clears it
// away when fresh data brings new pins.
export async function createGlobe(container, { pins = [], center = { lat: 20, lon: 0 }, onSelect, placesList } = {}) {
  let groups = groupPins(pins);
  const panel = createPanel(container, onSelect);
  const land = await loadLand();

  let view = null;
  const onPin = (group) => {
    view.focus(group.lat, group.lon);
    // One story with a card: open it. Otherwise list them so you can pick.
    if (group.stories.length === 1 && !group.stories[0].url) {
      panel.hide();
      onSelect(group.stories[0].id);
    } else {
      panel.show(group);
    }
  };

  // Draw the light SVG globe straight away, then swap in the 3D one once
  // three.js has downloaded. If 3D fails for any reason, the SVG one stays.
  view = createSvgGlobe(container, { groups, land, center, onPin, isPaused: panel.isOpen });
  if (supportsWebGL()) {
    try {
      const { createGlobe3D } = await import("./globe-3d.js");
      const view3d = createGlobe3D(container, { groups, land, center: view.center(), onPin, isPaused: panel.isOpen });
      view.destroy();
      view = view3d;
    } catch (error) {
      console.warn("3D globe unavailable, using the flat one.", error);
    }
  }
  container.dataset.mode = view.mode;

  const showPlaces = () => {
    if (placesList) renderPlaces(placesList, groups, (group) => {
      view.focus(group.lat, group.lon);
      panel.show(group);
    });
  };
  showPlaces();

  return {
    locate(storyId) {
      const group = groups.find((g) => g.stories.some((s) => s.id === storyId));
      if (!group) return;
      container.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
      view.focus(group.lat, group.lon);
      panel.show(group, storyId);
    },
    // Where a story's pin is on screen, in page pixels, or null.
    pointOf(storyId) {
      const group = groups.find((g) => g.stories.some((s) => s.id === storyId));
      return group ? view.screenPoint(group.lat, group.lon) : null;
    },
    setPins(next) {
      groups = groupPins(next);
      panel.hide();
      view.setGroups(groups);
      showPlaces();
    },
    destroy() {
      view.destroy();
      panel.destroy();
      if (placesList) placesList.replaceChildren();
    },
  };
}

// ----- The panel that lists a place's stories -----

function createPanel(container, onSelect) {
  const panel = el("div", { class: "globe-panel", hidden: true, "aria-live": "polite" });
  container.after(panel);
  let open = false;

  function hide() {
    panel.hidden = true;
    open = false;
  }

  function show(group, highlightId) {
    const count = group.stories.length;
    const what = group.kind === "conflict"
      ? (group.quiet ? "Conflict · nothing logged that day" : "Conflict")
      : `${count} ${count === 1 ? "story" : "stories"}`;
    panel.replaceChildren(
      el("div", { class: "globe-panel-head" },
        el("p", { class: "globe-panel-place" },
          group.place,
          el("span", { class: "muted" }, ` · ${what}`),
        ),
        el("button", { class: "globe-panel-close", type: "button", "aria-label": "Close", onclick: hide }, "×"),
      ),
      el("ul", {},
        group.stories.map((story) =>
          el("li", {},
            story.url
              ? el("a", { href: story.url, target: "_blank", rel: "noopener" },
                  story.label,
                  story.note && el("span", { class: "globe-panel-note" }, story.note))
              : el("button", {
                  type: "button",
                  class: story.id === highlightId ? "is-current" : null,
                  onclick: () => { hide(); onSelect(story.id); },
                }, story.label),
          ),
        ),
      ),
    );
    panel.hidden = false;
    open = true;
  }

  const onKey = (event) => { if (event.key === "Escape" && open) hide(); };
  document.addEventListener("keydown", onKey);
  function destroy() {
    document.removeEventListener("keydown", onKey);
    panel.remove();
  }
  return { show, hide, destroy, isOpen: () => open };
}

// ----- Place chips under the globe (also the keyboard way to reach pins) -----

function renderPlaces(list, groups, onPick) {
  list.replaceChildren(
    ...groups.map((group) =>
      el("li", {},
        el("button", { type: "button", class: group.kind === "conflict" ? "chip chip-conflict" : "chip", onclick: () => onPick(group) },
          group.place,
          group.kind === "conflict"
            ? el("span", { class: "chip-count" }, "Conflict")
            : el("span", { class: "chip-count" }, String(group.stories.length)),
        ),
      ),
    ),
  );
}

// ----- The flat SVG globe (the fallback) -----
//
// The math is an "orthographic projection": the view of a sphere from far
// away. For each latitude/longitude we work out an x/y on the screen and
// whether that point faces us (front) or is hidden behind the globe.

function createSvgGlobe(container, { groups, land, center, onPin, isPaused }) {
  const R = 100;
  let viewLon = center.lon;
  let viewLat = Math.max(-60, Math.min(60, center.lat));
  let anim = null;

  const root = svg("svg", { viewBox: "-110 -110 220 220", role: "img", "aria-label": "Globe with a pin for each story." });
  const sea = svg("circle", { class: "globe-sea", r: R });
  const grid = svg("path", { class: "globe-grid" });
  const landPath = svg("path", { class: "globe-land" });
  const pinLayer = svg("g");
  root.append(sea, grid, landPath, pinLayer);
  container.replaceChildren(root);

  // Every other land dot is plenty at this size and keeps it quick.
  const landDots = land.filter((_, i) => i % 2 === 0);

  function project(lat, lon) {
    const phi = lat * RAD;
    const lambda = (lon - viewLon) * RAD;
    const phi0 = viewLat * RAD;
    const facing = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(lambda);
    return {
      x: R * Math.cos(phi) * Math.sin(lambda),
      y: -R * (Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(lambda)),
      visible: facing > 0,
    };
  }

  // A path through [lat, lon] points that lifts the pen behind the globe.
  function linePath(points) {
    let d = "";
    let penDown = false;
    for (const [lat, lon] of points) {
      const p = project(lat, lon);
      if (p.visible) {
        d += `${penDown ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        penDown = true;
      } else {
        penDown = false;
      }
    }
    return d;
  }

  const gridLines = [];
  for (let lon = -180; lon < 180; lon += 30) {
    const line = [];
    for (let lat = -90; lat <= 90; lat += 3) line.push([lat, lon]);
    gridLines.push(line);
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const line = [];
    for (let lon = -180; lon <= 180; lon += 3) line.push([lat, lon]);
    gridLines.push(line);
  }

  function makeNodes(list) {
    return list.map((group) => {
      const conflict = group.kind === "conflict";
      const node = svg("g", {
        class: ["pin", conflict && "pin-conflict", group.quiet && "pin-quiet"].filter(Boolean).join(" "),
        tabindex: "0",
        role: "button",
        "aria-label": conflict ? `${group.place}, conflict: ${group.stories[0].label}` : `${group.place}, ${group.stories.length} stories`,
      },
        svg("title", {}, group.place),
        svg("circle", { class: "pin-pulse", r: 7 + Math.min(group.stories.length, 6) }),
        svg("circle", { class: "pin-dot", r: 4.5 }),
      );
      node.addEventListener("click", () => { if (!dragMoved) onPin(group); });
      node.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onPin(group); }
      });
      pinLayer.append(node);
      return { group, node };
    });
  }
  let pinNodes = makeNodes(groups);

  function render() {
    grid.setAttribute("d", gridLines.map(linePath).join(""));
    // Each land dot is a zero-length line with round ends, which draws a dot.
    let d = "";
    for (const [lat, lon] of landDots) {
      const p = project(lat, lon);
      if (p.visible) d += `M${p.x.toFixed(1)} ${p.y.toFixed(1)}h0`;
    }
    landPath.setAttribute("d", d);
    for (const { group, node } of pinNodes) {
      const p = project(group.lat, group.lon);
      node.style.display = p.visible ? "" : "none";
      if (p.visible) node.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    }
  }

  // ----- Dragging -----
  let dragging = false;
  let dragMoved = false;
  let lastX = 0;
  let lastY = 0;
  let resumeAt = 0;

  const onDown = (event) => {
    dragging = true;
    dragMoved = false;
    anim = null;
    lastX = event.clientX;
    lastY = event.clientY;
  };
  const onMove = (event) => {
    if (!dragging) return;
    const scale = 220 / container.clientWidth;
    const dx = (event.clientX - lastX) * scale;
    const dy = (event.clientY - lastY) * scale;
    if (Math.abs(dx) + Math.abs(dy) > 1) dragMoved = true;
    lastX = event.clientX;
    lastY = event.clientY;
    viewLon -= dx * 0.6;
    viewLat = Math.max(-60, Math.min(60, viewLat + dy * 0.6));
    render();
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    resumeAt = performance.now() + 3000;
  };
  container.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);

  // ----- Slow spin, only while the globe is on screen -----
  let frame = null;
  let last = 0;
  function tick(now) {
    if (anim) {
      const t = Math.min(1, (now - anim.start) / anim.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      viewLon = anim.fromLon + (anim.toLon - anim.fromLon) * ease;
      viewLat = anim.fromLat + (anim.toLat - anim.fromLat) * ease;
      if (t === 1) { anim = null; resumeAt = now + 4000; }
      render();
    } else if (!dragging && now > resumeAt && !isPaused() && !reducedMotion.matches && now - last > 33) {
      viewLon += 0.15;   // drawn about 30 times a second
      last = now;
      render();
    }
    frame = requestAnimationFrame(tick);
  }
  const observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && frame === null) frame = requestAnimationFrame(tick);
    if (!entry.isIntersecting && frame !== null) { cancelAnimationFrame(frame); frame = null; }
  });
  observer.observe(container);
  render();

  return {
    mode: "flat",
    center: () => ({ lat: viewLat, lon: viewLon }),
    // Where a place is on screen, in page pixels (for the market lines).
    screenPoint(lat, lon) {
      const p = project(lat, lon);
      const rect = root.getBoundingClientRect();
      return { x: rect.left + ((p.x + 110) / 220) * rect.width, y: rect.top + ((p.y + 110) / 220) * rect.height, visible: p.visible };
    },
    setGroups(next) {
      pinLayer.replaceChildren();
      pinNodes = makeNodes(next);
      render();
    },
    focus(lat, lon) {
      // Turn the short way round.
      const toLon = viewLon + ((((lon - viewLon) % 360) + 540) % 360) - 180;
      const toLat = Math.max(-60, Math.min(60, lat));
      if (reducedMotion.matches) {
        viewLon = toLon;
        viewLat = toLat;
        resumeAt = performance.now() + 4000;
        render();
        return;
      }
      anim = { fromLon: viewLon, fromLat: viewLat, toLon, toLat, start: performance.now(), duration: 900 };
    },
    destroy() {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      container.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    },
  };
}
