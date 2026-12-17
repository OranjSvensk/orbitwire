// The local strip, under the local map: weather for each town, any
// weather alerts, a link to Colorado road conditions, and this week's
// "things to do this weekend" guides from local outlets.
//
// The live layer writes data/local.json about every 30 minutes
// (scripts/update_live.py). Weather comes from the National Weather
// Service's free API. Roads are a link to CDOT's COtrip, because CDOT's
// data feed needs a registered key. Events are links to local outlets'
// weekend round-ups, not a copy of their calendars.

import { el } from "./dom.js";
import { safeUrl } from "./ai.js";
import { formatDate, formatTime } from "./format.js";

const STALE_HOURS = 6;

function link(url, text, attrs = {}) {
  const href = safeUrl(url);
  return href
    ? el("a", { href, target: "_blank", rel: "noopener", ...attrs }, text)
    : el("span", attrs, text);
}

function temp(period) {
  return typeof period?.temp === "number" ? `${period.temp}°${period.unit === "C" ? "C" : ""}` : "–";
}

function town(place) {
  const [now, next] = place.periods || [];
  if (!now) return null;
  const rain = typeof now.rain_chance === "number" && now.rain_chance >= 20 ? ` · ${now.rain_chance}% chance of rain or snow` : "";
  return el("li", { class: "local-town" },
    el("div", { class: "local-town-head" },
      el("span", { class: "local-town-name" }, link(place.link, place.name, { title: `Full forecast for ${place.name} on weather.gov` })),
      el("span", { class: "local-town-temp", "aria-label": `${now.name}: ${temp(now)}` }, temp(now)),
    ),
    el("p", { class: "local-town-short" }, `${now.name}: ${now.short || ""}${rain}`),
    next && el("p", { class: "local-town-next" }, `${next.name}: ${temp(next)}, ${(next.short || "").toLowerCase()}`),
  );
}

// One line per alert, even when it covers several towns.
function alerts(weather) {
  const byId = new Map();
  for (const place of weather) {
    for (const alert of place.alerts || []) {
      const key = alert.id || alert.headline || alert.event;
      if (!byId.has(key)) byId.set(key, { ...alert, towns: [] });
      byId.get(key).towns.push(place.name);
    }
  }
  return [...byId.values()];
}

export function renderLocalStrip(container, { local, timeZone, now = new Date() }) {
  const weather = (local?.weather || []).filter((place) => (place.periods || []).length);
  const roads = local?.roads || [];
  const events = local?.events || [];
  if (!weather.length && !roads.length && !events.length) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }
  const stale = local.updated_at && now - new Date(local.updated_at) > STALE_HOURS * 3600 * 1000;
  const warnings = alerts(weather);

  container.hidden = false;
  // replaceChildren would print false as text, so the blocks are
  // gathered first and the empty ones dropped.
  const blocks = [
    warnings.length > 0 && el("ul", { class: "local-alerts", "aria-label": "Weather alerts" },
      warnings.map((alert) =>
        el("li", { class: `local-alert is-${(alert.severity || "unknown").toLowerCase()}` },
          el("strong", {}, alert.event || "Weather alert"),
          ` · ${alert.towns.join(", ")}`,
          alert.ends && el("span", { class: "local-alert-ends" }, ` · until ${formatTime(alert.ends, timeZone)}`)))),
    weather.length > 0 && el("section", { class: "local-block", "aria-label": "Weather" },
      el("h3", { class: "local-heading" }, "Weather"),
      el("ul", { class: "local-towns" }, weather.map(town)),
      el("p", { class: "local-source" },
        "From the ", link("https://www.weather.gov/bou/", "National Weather Service"),
        local.updated_at ? `, checked ${formatTime(local.updated_at, timeZone)}` : "",
        stale ? ". This may be out of date." : ""),
    ),
    roads.length > 0 && el("section", { class: "local-block", "aria-label": "Roads" },
      el("h3", { class: "local-heading" }, "Roads"),
      el("ul", { class: "local-links" },
        roads.map((road) => el("li", {},
          link(road.url, road.name),
          road.note && el("span", { class: "local-note" }, road.note)))),
    ),
    events.length > 0 && el("section", { class: "local-block", "aria-label": "Weekend guides" },
      el("h3", { class: "local-heading" }, "Weekend guides"),
      el("ul", { class: "local-links" },
        events.map((event) => el("li", {},
          link(event.url, event.title),
          el("span", { class: "local-note" }, [
            event.source,
            event.area,
            event.published_at && formatDate(event.published_at.slice(0, 10)),
          ].filter(Boolean).join(" · "))))),
    ),
  ].filter(Boolean);
  container.replaceChildren(...blocks);
}
