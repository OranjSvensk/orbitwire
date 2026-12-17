// Land for the globes, stored as dots.
//
// assets/land-dots.json spreads `count` points evenly over the Earth (a
// "Fibonacci sphere") and keeps one bit per point: 1 if it's on land.
// This rebuilds the same points and returns the land ones as [lat, lon].
// scripts/make-land-dots.mjs makes the file, with the same point formula.

import { loadOptional } from "./data.js";

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // about 137.5 degrees

export async function loadLand(path = "assets/land-dots.json") {
  const data = await loadOptional(path, null);
  if (!data || !data.count || !data.land) return [];

  const bits = Uint8Array.from(atob(data.land), (c) => c.charCodeAt(0));
  const dots = [];
  for (let i = 0; i < data.count; i++) {
    if (!(bits[i >> 3] & (1 << (i & 7)))) continue; // ocean
    const lat = (Math.asin(1 - ((i + 0.5) * 2) / data.count) * 180) / Math.PI;
    const lon = ((((i * GOLDEN_ANGLE * 180) / Math.PI) % 360) + 360) % 360 - 180;
    dots.push([lat, lon]);
  }
  return dots;
}
