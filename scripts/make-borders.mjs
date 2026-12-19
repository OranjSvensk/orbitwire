// Makes assets/borders.json: the country borders and country names the
// 3D globe draws over the Earth.
//
// You only need this if you want different borders or labels. The finished
// file is already in the repo.
//
// How it works:
//   1. Read Natural Earth's countries from the world-atlas package
//      (countries-50m.json, public domain).
//   2. Keep only the border lines two countries share (coastlines are
//      already in the Earth picture, so they'd only add clutter).
//   3. Round every point to 0.02 degrees (about 2 km) and drop points that
//      land on the same spot, so the file stays small.
//   4. Work out a spot for each country's name: the middle of its biggest
//      piece of land. Bigger countries get a lower "rank", which the globe
//      uses to show them first when you're zoomed out.
//
// Run it with Node.js from the repo folder:
//   npm pack world-atlas@2 && tar xzf world-atlas-2.0.2.tgz
//   node scripts/make-borders.mjs package/countries-50m.json

import { readFileSync, writeFileSync } from "node:fs";

const [file] = process.argv.slice(2);
if (!file) {
  console.error("Usage: node scripts/make-borders.mjs path/to/countries-50m.json");
  process.exit(1);
}
const topo = JSON.parse(readFileSync(file, "utf8"));
const STEP = 0.02;
const round = (v) => Math.round(v / STEP) * STEP;

// TopoJSON stores each line ("arc") once, as small steps from the previous
// point. Undo that to get real longitudes and latitudes.
const { scale, translate } = topo.transform;
const arcs = topo.arcs.map((arc) => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => {
    x += dx; y += dy;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
  });
});

const countries = topo.objects.countries.geometries;

// How many countries use each arc. Two means it's a border between them.
const uses = new Map();
const polygonsOf = (geom) => (geom.type === "Polygon" ? [geom.arcs] : geom.type === "MultiPolygon" ? geom.arcs : []);
for (const geom of countries) {
  for (const polygon of polygonsOf(geom)) {
    for (const ringArcs of polygon) {
      for (const i of ringArcs) {
        const index = i < 0 ? ~i : i;
        uses.set(index, (uses.get(index) || 0) + 1);
      }
    }
  }
}

const lines = [];
for (const [index, count] of uses) {
  if (count < 2) continue;
  const flat = [];
  let last = "";
  for (const [lon, lat] of arcs[index]) {
    const key = `${round(lon)},${round(lat)}`;
    if (key === last) continue;
    last = key;
    flat.push(Number(round(lon).toFixed(2)), Number(round(lat).toFixed(2)));
  }
  if (flat.length >= 4) lines.push(flat);
}

// ----- Name spots -----

function ring(arcIndexes) {
  const points = [];
  for (const i of arcIndexes) {
    const arc = i < 0 ? [...arcs[~i]].reverse() : arcs[i];
    points.push(...(points.length ? arc.slice(1) : arc));
  }
  return points;
}

// Area and middle of a ring, on a flat lon/lat grid with longitude squashed
// by cos(latitude). Good enough to pick a spot for a label.
function areaAndMiddle(points) {
  const lat0 = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  let area = 0, cx = 0, cy = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = [points[i][0] * k, points[i][1]];
    const [x2, y2] = [points[i + 1][0] * k, points[i + 1][1]];
    const cross = x1 * y2 - x2 * y1;
    area += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  area /= 2;
  if (Math.abs(area) < 1e-9) return { area: 0, lon: points[0][0], lat: points[0][1] };
  return { area: Math.abs(area), lon: cx / (6 * area) / k, lat: cy / (6 * area) };
}

// Shorter names for a few long ones, so they fit on the globe.
const SHORT = {
  "United States of America": "United States",
  "Dem. Rep. Congo": "DR Congo",
  "Central African Rep.": "Central African Republic",
  "Bosnia and Herz.": "Bosnia and Herzegovina",
  "Dominican Rep.": "Dominican Republic",
  "Eq. Guinea": "Equatorial Guinea",
  "S. Sudan": "South Sudan",
  "W. Sahara": "Western Sahara",
  "Fr. S. Antarctic Lands": "French Southern Lands",
  "Falkland Is.": "Falkland Islands",
  "Solomon Is.": "Solomon Islands",
};

const labels = [];
for (const geom of countries) {
  const lons = polygonsOf(geom).flatMap((polygon) => ring(polygon[0]).map((p) => p[0]));
  geom.crossesDateLine = lons.some((lon) => lon > 170) && lons.some((lon) => lon < -170);
  const name = SHORT[geom.properties?.name] || geom.properties?.name;
  if (!name) continue;
  let best = null;
  for (const polygon of polygonsOf(geom)) {
    // Pieces that cross the 180° line (most of Russia) jump from +179° to
    // -179°. Move the western half over by 360° so the outline is whole.
    const outer = ring(polygon[0]).map(([lon, lat]) => [lon < 0 && geom.crossesDateLine ? lon + 360 : lon, lat]);
    const spot = areaAndMiddle(outer);
    if (spot.lon > 180) spot.lon -= 360;
    if (!best || spot.area > best.area) best = spot;
  }
  if (best && best.area > 0.5) labels.push({ name, lat: best.lat, lon: best.lon, area: best.area });
}
labels.sort((a, b) => b.area - a.area);

const out = {
  source: "Natural Earth 1:50m countries via the world-atlas package (public domain)",
  lines,
  // [name, lat, lon]. Biggest country first.
  labels: labels.map((l) => [l.name, Number(l.lat.toFixed(2)), Number(l.lon.toFixed(2))]),
};
writeFileSync("assets/borders.json", JSON.stringify(out));
console.log(`Wrote assets/borders.json: ${lines.length} border lines, ${lines.reduce((n, l) => n + l.length / 2, 0)} points, ${labels.length} names.`);
