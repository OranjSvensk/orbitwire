// The small local map that sits beside the globe.
// It places the towns from settings.json, plus a pin for each local story,
// on a simple flat map. (A real street map can replace this later.)

import { svg } from "./dom.js";

const WIDTH = 400;
const HEIGHT = 300;
const PAD = 48;

export function createLocalMap(container, { places = [], pins = [], onSelect } = {}) {
  const points = [...places, ...pins];
  if (points.length === 0) {
    container.replaceChildren();
    return;
  }

  // Find the box that holds every point.
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLon = Math.min(...lons), maxLon = Math.max(...lons);
  // A degree of longitude is shorter than a degree of latitude away from the
  // equator, so squash x by cos(latitude) to keep distances honest.
  const squash = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
  const spanX = Math.max((maxLon - minLon) * squash, 0.01);
  const spanY = Math.max(maxLat - minLat, 0.01);
  const scale = Math.min((WIDTH - PAD * 2) / spanX, (HEIGHT - PAD * 2) / spanY);
  const offsetX = (WIDTH - spanX * scale) / 2;
  const offsetY = (HEIGHT - spanY * scale) / 2;

  const toXY = ({ lat, lon }) => ({
    x: offsetX + (lon - minLon) * squash * scale,
    y: offsetY + (maxLat - lat) * scale,
  });

  const root = svg("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: "img", "aria-label": `Map of ${places.map((p) => p.name).join(", ")}` },
    svg("rect", { class: "local-bg", width: WIDTH, height: HEIGHT, rx: 10 }),
  );

  for (const place of places) {
    const { x, y } = toXY(place);
    root.append(
      svg("circle", { class: "local-place", cx: x, cy: y, r: 3 }),
      svg("text", { class: "local-label", x: x + 8, y: y + 4 }, place.name),
    );
  }

  // Stories go on top, nudged up a little so they don't cover the town dot.
  for (const pin of pins) {
    const { x, y } = toXY(pin);
    const group = svg("g", { class: "pin", tabindex: "0", role: "button", "aria-label": `${pin.label} (${pin.place})`, transform: `translate(${x} ${y - 10})` },
      svg("title", {}, `${pin.label} · ${pin.place}`),
      svg("circle", { class: "pin-pulse", r: 9 }),
      svg("circle", { class: "pin-dot", r: 4.5 }),
    );
    const open = () => onSelect && onSelect(pin.id);
    group.addEventListener("click", open);
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
    });
    root.append(group);
  }

  container.replaceChildren(root);
}
