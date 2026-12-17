// Makes the small country outlines that the Conflicts tab draws under each
// conflict map: data/conflicts/basemaps/<id>.json.
//
// You only need this when a new conflict is added, or a map's area
// ("view.bbox" in its data file) changes. The finished files are already in
// the repo.
//
// How it works:
//   1. Read every conflict listed in data/conflicts/index.json and its map
//      area (view.bbox = [west, south, east, north] in degrees).
//   2. Take Natural Earth's country outlines from the world-atlas package
//      (public domain data, ISC-licensed package). Small areas use the
//      detailed 1:10m outlines, bigger ones the 1:50m outlines.
//   3. Cut each country to the map area (plus a margin), drop points that
//      are too close together to see, and round to 3 decimals.
//
// Run it with Node.js from the repo folder:
//   npm pack world-atlas@2 && tar xzf world-atlas-2.0.2.tgz
//   node scripts/make-conflict-basemaps.mjs package

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const atlasDir = process.argv[2];
if (!atlasDir) {
  console.error("Usage: node scripts/make-conflict-basemaps.mjs path/to/world-atlas/package");
  process.exit(1);
}

const DATA = "data/conflicts";
const index = JSON.parse(readFileSync(join(DATA, "index.json"), "utf8"));

// ----- TopoJSON to plain [lon, lat] rings -----
// TopoJSON stores each border line ("arc") once, as small steps from the
// previous point. Undo that, then join arcs into closed rings.
function decode(topo) {
  const { scale, translate } = topo.transform;
  const arcs = topo.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => {
      x += dx; y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
  const ring = (indexes) => {
    const points = [];
    for (const i of indexes) {
      const arc = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
      points.push(...(points.length ? arc.slice(1) : arc));
    }
    return points;
  };
  return topo.objects.countries.geometries.map((g) => {
    let polygons = [];
    if (g.type === "Polygon") polygons = [g.arcs];
    else if (g.type === "MultiPolygon") polygons = g.arcs;
    return { name: g.properties.name, rings: polygons.flatMap((p) => p.map(ring)) };
  });
}

// Natural Earth draws Crimea as part of Russia. Orbitwire uses the
// internationally recognised border, so Crimea's outline is moved to
// Ukraine here. (The Ukraine map still shades it as Russian-held.)
function recogniseCrimea(list) {
  const russia = list.find((c) => c.name === "Russia");
  const ukraine = list.find((c) => c.name === "Ukraine");
  if (!russia || !ukraine) return list;
  const inCrimea = (ring) => {
    const lon = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
    const lat = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
    return lon > 32.4 && lon < 36.7 && lat > 44.3 && lat < 46.2;
  };
  ukraine.rings.push(...russia.rings.filter(inCrimea));
  russia.rings = russia.rings.filter((ring) => !inCrimea(ring));
  return list;
}

const atlases = {};
function countries(detail) {
  if (!atlases[detail]) {
    const file = join(atlasDir, `countries-${detail}.json`);
    atlases[detail] = recogniseCrimea(decode(JSON.parse(readFileSync(file, "utf8"))));
  }
  return atlases[detail];
}

// ----- Cut a ring to a rectangle (Sutherland-Hodgman) -----
function clipRing(points, [w, s, e, n]) {
  const edges = [
    [(p) => p[0] >= w, (a, b) => cross(a, b, 0, w)],
    [(p) => p[0] <= e, (a, b) => cross(a, b, 0, e)],
    [(p) => p[1] >= s, (a, b) => cross(a, b, 1, s)],
    [(p) => p[1] <= n, (a, b) => cross(a, b, 1, n)],
  ];
  let out = points;
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      if (inside(current)) {
        if (!inside(previous)) out.push(cut(previous, current));
        out.push(current);
      } else if (inside(previous)) {
        out.push(cut(previous, current));
      }
    }
    if (!out.length) return [];
  }
  return out;
}

function cross(a, b, axis, value) {
  const t = (value - a[axis]) / (b[axis] - a[axis]);
  return axis === 0 ? [value, a[1] + t * (b[1] - a[1])] : [a[0] + t * (b[0] - a[0]), value];
}

// Drop points closer than `tolerance` degrees to the last kept point.
function thin(points, tolerance) {
  const kept = [];
  for (const p of points) {
    const last = kept[kept.length - 1];
    if (!last || Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) >= tolerance) kept.push(p);
  }
  return kept;
}

const round = (v) => Math.round(v * 1000) / 1000;

mkdirSync(join(DATA, "basemaps"), { recursive: true });

for (const entry of index.conflicts) {
  const conflict = JSON.parse(readFileSync(join(DATA, entry.file), "utf8"));
  const [w, s, e, n] = conflict.view.bbox;
  const span = Math.max(e - w, n - s);
  const detail = span < 6 ? "10m" : "50m";
  const margin = span * 0.25;
  const box = [w - margin, s - margin, e + margin, n + margin];
  const tolerance = span / 900;

  const shapes = [];
  for (const country of countries(detail)) {
    const rings = country.rings
      .map((r) => thin(clipRing(r, box), tolerance).map(([x, y]) => [round(x), round(y)]))
      .filter((r) => r.length >= 3);
    if (rings.length) shapes.push({ name: country.name, rings });
  }

  const file = join(DATA, "basemaps", `${conflict.id}.json`);
  writeFileSync(file, JSON.stringify({
    source: `Natural Earth 1:${detail.replace("m", "")} million country outlines, via the world-atlas package. Public domain.`,
    view_bbox: conflict.view.bbox,   // lets scripts/check_conflicts.py spot a stale basemap
    bbox: box.map(round),
    countries: shapes,
  }));
  console.log(`${file}: ${shapes.length} countries, ${detail}`);
}
