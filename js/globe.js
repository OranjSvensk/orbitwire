// A light, dependency-free globe drawn in SVG.
//
// This is a stand-in for the real 3D globe (with land and a texture) that
// comes in a later step. It already does the parts the page needs:
// it spins slowly, you can drag it, and every story gets a pin you can tap.
//
// The math is an "orthographic projection": the view of a sphere from far
// away. For each latitude/longitude we work out an x/y on the screen and
// whether that point faces us (front) or is hidden behind the globe.

import { svg, reducedMotion } from "./dom.js";

const R = 100;                       // globe radius in SVG units
const toRad = (deg) => (deg * Math.PI) / 180;

export function createGlobe(container, { pins = [], center = { lat: 20, lon: 0 }, onSelect } = {}) {
  // The point of the globe that faces the viewer. Starts on the home region.
  let viewLon = center.lon;
  let viewLat = Math.max(-60, Math.min(60, center.lat));

  const root = svg("svg", { viewBox: "-110 -110 220 220", role: "img", "aria-label": container.getAttribute("aria-label") });
  const sea = svg("circle", { class: "globe-sea", r: R });
  const grid = svg("path", { class: "globe-grid" });
  const pinLayer = svg("g");
  root.append(sea, grid, pinLayer);
  container.replaceChildren(root);

  function project(lat, lon) {
    const phi = toRad(lat);
    const lambda = toRad(lon - viewLon);
    const phi0 = toRad(viewLat);
    const facing = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(lambda);
    return {
      x: R * Math.cos(phi) * Math.sin(lambda),
      y: -R * (Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(lambda)),
      visible: facing > 0,
    };
  }

  // Builds an SVG path through a list of [lat, lon] points,
  // lifting the pen wherever the line goes behind the globe.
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

  // Lines of longitude (meridians) and latitude (parallels) every 30 degrees.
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

  // One pin per story. Each pin is a button for keyboards and screen readers.
  const pinNodes = pins.map((pin) => {
    const group = svg("g", { class: "pin", tabindex: "0", role: "button", "aria-label": `${pin.label} (${pin.place})` },
      svg("title", {}, `${pin.label} · ${pin.place}`),
      svg("circle", { class: "pin-pulse", r: 9 }),
      svg("circle", { class: "pin-dot", r: 4.5 }),
    );
    const open = () => onSelect && onSelect(pin.id);
    group.addEventListener("click", () => { if (!dragMoved) open(); });
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
    });
    pinLayer.append(group);
    return { pin, group };
  });

  function render() {
    grid.setAttribute("d", gridLines.map(linePath).join(""));
    for (const { pin, group } of pinNodes) {
      const p = project(pin.lat, pin.lon);
      group.style.display = p.visible ? "" : "none";
      if (p.visible) group.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    }
  }

  // ----- Dragging (mouse, finger or pen) -----
  let dragging = false;
  let dragMoved = false;
  let lastX = 0;
  let lastY = 0;
  let resumeAt = 0;                  // when auto-spin starts again after a drag

  container.addEventListener("pointerdown", (event) => {
    dragging = true;
    dragMoved = false;
    lastX = event.clientX;
    lastY = event.clientY;
  });
  window.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const scale = 220 / container.clientWidth;   // screen pixels -> SVG units
    const dx = (event.clientX - lastX) * scale;
    const dy = (event.clientY - lastY) * scale;
    if (Math.abs(dx) + Math.abs(dy) > 1) dragMoved = true;
    lastX = event.clientX;
    lastY = event.clientY;
    viewLon -= dx * 0.6;
    viewLat = Math.max(-60, Math.min(60, viewLat + dy * 0.6));
    render();
  });
  window.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    resumeAt = performance.now() + 3000;
  });

  // ----- Slow auto-spin, only while the globe is on screen -----
  let frame = null;
  function tick(now) {
    if (!dragging && now > resumeAt && !reducedMotion.matches) {
      viewLon += 0.05;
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
}
