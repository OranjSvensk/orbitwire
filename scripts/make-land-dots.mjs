// Makes assets/land-dots.json, the land shape the 3D globe draws as dots.
//
// You only need this if you want to change how many dots the globe has.
// The finished file is already in the repo.
//
// How it works:
//   1. Spread N points evenly over a sphere (a "Fibonacci sphere").
//   2. Keep the ones that fall on land, using Natural Earth's land outline
//      from the world-atlas package (land-110m.json, public domain).
//   3. Save one bit per point (1 = land) as base64, so the file stays tiny.
//      The page rebuilds the same points from N and keeps the land ones.
//
// Run it with Node.js from the repo folder:
//   npm pack world-atlas@2 && tar xzf world-atlas-2.0.2.tgz
//   node scripts/make-land-dots.mjs package/land-110m.json 40000

import { readFileSync, writeFileSync } from "node:fs";

const [file, countArg] = process.argv.slice(2);
if (!file) {
  console.error("Usage: node scripts/make-land-dots.mjs path/to/land-110m.json [number of points]");
  process.exit(1);
}
const N = Number(countArg) || 40000;
const topo = JSON.parse(readFileSync(file, "utf8"));

// TopoJSON stores each border line ("arc") once, as small steps from the
// previous point. Undo that to get real longitudes and latitudes.
const { scale, translate } = topo.transform;
const arcs = topo.arcs.map((arc) => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => {
    x += dx; y += dy;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
  });
});

function ring(arcIndexes) {
  const points = [];
  for (const i of arcIndexes) {
    // A negative index means "this arc, backwards" (~i is the real index).
    const arc = i < 0 ? [...arcs[~i]].reverse() : arcs[i];
    points.push(...(points.length ? arc.slice(1) : arc));
  }
  return points;
}

// A few islands cross the 180° line (Fiji, the tip of Russia). Their
// outline jumps from +179° to -179°, which would look like a ring around the
// whole world. Unwrap it so the longitudes run on past 180° instead.
function unwrap(points) {
  let shift = 0;
  return points.map(([lon, lat], i) => {
    if (i > 0) {
      const prev = points[i - 1][0];
      if (lon - prev > 180) shift -= 360;
      if (prev - lon > 180) shift += 360;
    }
    return [lon + shift, lat];
  });
}

// Every ring of every land polygon, with a bounding box to skip most tests.
const rings = [];
function addPolygon(polygon) {
  for (const r of polygon) {
    const pts = unwrap(ring(r));
    const lons = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    rings.push({ pts, minLon: Math.min(...lons), maxLon: Math.max(...lons), minLat: Math.min(...lats), maxLat: Math.max(...lats) });
  }
}
for (const geom of Object.values(topo.objects)[0].geometries) {
  if (geom.type === "Polygon") addPolygon(geom.arcs);
  if (geom.type === "MultiPolygon") geom.arcs.forEach(addPolygon);
}

// Standard "ray casting" test: count how many ring edges a line going
// east from the point crosses. Odd means inside. Holes (lakes) count too,
// which flips them back to "outside", as they should be.
function isLand(lon, lat) {
  // Unwrapped rings may sit past 180°, so also try the same spot a turn away.
  return [lon, lon + 360, lon - 360].some((x) => insideAny(x, lat));
}

function insideAny(lon, lat) {
  let inside = false;
  for (const r of rings) {
    if (lon < r.minLon || lon > r.maxLon || lat < r.minLat || lat > r.maxLat) continue;
    const p = r.pts;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i];
      const [xj, yj] = p[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// The same point formula as js/globe-3d.js. Keep them in step.
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const bits = new Uint8Array(Math.ceil(N / 8));
let land = 0;
for (let i = 0; i < N; i++) {
  const lat = (Math.asin(1 - ((i + 0.5) * 2) / N) * 180) / Math.PI;
  const lon = ((((i * GOLDEN * 180) / Math.PI) % 360) + 360) % 360 - 180;
  if (isLand(lon, lat)) {
    bits[i >> 3] |= 1 << (i & 7);
    land++;
  }
}

writeFileSync("assets/land-dots.json", JSON.stringify({
  about: "Land dots for the Orbitwire globe. Made by scripts/make-land-dots.mjs from Natural Earth (public domain).",
  count: N,
  land: Buffer.from(bits).toString("base64"),
}) + "\n");
console.log(`${land} of ${N} points are land. Wrote assets/land-dots.json`);
