// The Conflicts tab.
//
// data/conflicts/index.json lists the conflicts. Each one has its own file
// (for example data/conflicts/ukraine.json) with a map, dated updates and
// the sources behind them, and a basemap of country outlines in
// data/conflicts/basemaps/. A conflict's files are only loaded when you
// open it, so the rest of the page stays quick.
//
// Every claim names who made it. Where the sides disagree, their accounts
// are shown next to each other instead of picking one. See docs/conflicts.md.

import { el, scrollBehavior } from "./dom.js";
import { loadJSON } from "./data.js";
import { formatDate } from "./format.js";
import { createConflictMap, kindName } from "./conflict-map.js";

const BASE = "data/conflicts/";

// Pins for the globe, one per conflict. Their ids start with "conflict:" so
// the globe can tell them apart from news stories.
export function conflictPins(index) {
  return (index.conflicts || []).map((c) => ({
    id: `conflict:${c.id}`,
    kind: "conflict",
    label: c.name,
    place: c.place || c.name,
    lat: c.lat,
    lon: c.lon,
  }));
}

export function renderConflicts(container, { index, onShowOnGlobe }) {
  const list = index.conflicts || [];
  if (!list.length) {
    container.replaceChildren(el("p", { class: "muted" }, "No conflicts are listed yet."));
    return { open() {} };
  }

  const chips = el("ul", { class: "chip-row conflict-chips", "aria-label": "Pick a conflict" });
  const view = el("div", { class: "conflict-view", "aria-live": "polite", "aria-busy": "false" });
  const buttons = new Map();

  for (const c of list) {
    const button = el("button", {
      type: "button",
      class: "chip",
      "aria-pressed": "false",
      onclick: () => open(c.id, { scroll: false }),
    }, c.name);
    buttons.set(c.id, button);
    chips.append(el("li", {}, button));
  }

  container.replaceChildren(
    el("p", { class: "summary" },
      "Major wars and conflicts, with a rough map and dated updates for each. Accounts from each side are labelled and shown next to each other, together with independent trackers and news agencies, because reporting on wars is often one-sided."),
    chips,
    view,
  );

  const cache = new Map();   // id -> Promise of { conflict, basemap }
  let current = null;
  let currentMap = null;

  function load(entry) {
    if (!cache.has(entry.id)) {
      const promise = Promise.all([
        loadJSON(BASE + (entry.file || `${entry.id}.json`)),
        loadJSON(`${BASE}basemaps/${entry.id}.json`),
      ]).then(([conflict, basemap]) => ({ conflict, basemap }));
      promise.catch(() => cache.delete(entry.id));   // let a later tap try again
      cache.set(entry.id, promise);
    }
    return cache.get(entry.id);
  }

  async function open(id, { scroll = true } = {}) {
    const entry = list.find((c) => c.id === id) || list[0];
    current = entry.id;
    for (const [key, button] of buttons) button.setAttribute("aria-pressed", String(key === entry.id));
    buttons.get(entry.id).scrollIntoView({ block: "nearest", inline: "center" });
    view.setAttribute("aria-busy", "true");

    let data;
    try {
      data = await load(entry);
    } catch (error) {
      console.warn(error);
      if (current !== entry.id) return;
      view.setAttribute("aria-busy", "false");
      view.replaceChildren(el("p", { class: "muted" }, `Couldn't load ${entry.name}. Try again in a moment.`));
      return;
    }
    if (current !== entry.id) return;   // someone tapped another conflict meanwhile

    currentMap?.destroy();
    currentMap = renderConflict(view, data, { onShowOnGlobe: () => onShowOnGlobe?.(entry.id) });
    view.setAttribute("aria-busy", "false");
    if (scroll) view.scrollIntoView({ block: "start", behavior: scrollBehavior() });
  }

  open(list[0].id, { scroll: false });
  return { open };
}

// ---------------------------------------------------------------------------
// One conflict

function renderConflict(view, { conflict, basemap }, { onShowOnGlobe }) {
  const parties = new Map(conflict.parties.map((p) => [p.id, p]));
  const sources = new Map(conflict.sources.map((s) => [s.id, s]));
  const placeNames = new Set(conflict.places.map((p) => p.name));

  // A short link to a source: "Reuters, Dec 16". The full name, origin and
  // side are listed under Sources at the bottom.
  const cite = (id) => {
    const source = sources.get(id);
    if (!source) return null;
    const text = `${source.name}${source.date ? `, ${formatDate(source.date)}` : ""}`;
    const title = [source.origin, source.side ? `${parties.get(source.side)?.name || source.side} side` : null].filter(Boolean).join(" · ");
    return source.url
      ? el("a", { class: "cite", href: source.url, target: "_blank", rel: "noopener", title }, text)
      : el("span", { class: "cite", title }, text);
  };
  const cites = (ids = []) => {
    const parts = ids.map(cite).filter(Boolean);
    if (!parts.length) return null;
    return el("span", { class: "cites" }, "Source: ", parts.flatMap((p, i) => (i ? [", ", p] : [p])));
  };

  const swatch = (partyId) => {
    const color = parties.get(partyId)?.color;
    return el("span", { class: `swatch side-${color || "neutral"}`, "aria-hidden": "true" });
  };

  // ----- Header -----
  const header = el("header", { class: "conflict-head" },
    el("h2", { class: "conflict-title" }, conflict.name),
    el("p", { class: "conflict-meta muted small" },
      `${conflict.region} · Updated ${formatDate(conflict.as_of)}`),
    el("p", { class: "conflict-status" }, conflict.status),
  );

  // ----- Map -----
  const mapBox = el("div", { class: "cmap-box" });
  const detail = el("div", { class: "cmap-detail", "aria-live": "polite" },
    el("p", { class: "muted small" }, "Tap a place on the map for what's happening there."));

  const showPlace = (place) => {
    detail.replaceChildren(
      el("p", { class: "cmap-detail-title" },
        el("span", { class: `kind-dot kind-${place.kind || "city"}`, "aria-hidden": "true" }),
        el("strong", {}, place.name),
        el("span", { class: "muted small" }, ` · ${kindName(place.kind)}`)),
      place.note ? el("p", {}, place.note) : null,
      cites(place.source_ids),
    );
    for (const chip of placeChips.querySelectorAll("button")) {
      chip.setAttribute("aria-pressed", String(chip.dataset.place === place.name));
    }
  };

  const placeChips = el("ul", { class: "chip-row", "aria-label": "Places on this map" },
    conflict.places.map((place) => el("li", {},
      el("button", {
        type: "button",
        class: "chip",
        "data-place": place.name,
        "aria-pressed": "false",
        onclick: () => map.focus(place.name),
      }, place.name))),
  );

  const legend = el("ul", { class: "cmap-legend small" },
    conflict.areas.map((area) => el("li", {}, swatch(area.party), area.label)),
    usedKinds(conflict.places).map((kind) =>
      el("li", {}, el("span", { class: `kind-dot kind-${kind}`, "aria-hidden": "true" }), kindName(kind))),
  );

  const areaNotes = conflict.areas.map((area) =>
    el("p", { class: "muted small" }, area.note || "", " ", cites(area.source_ids)));

  const figure = el("figure", { class: "map-card conflict-map-card" },
    mapBox,
    el("figcaption", {},
      conflict.areas.length ? "Rough map" : "Places in the news",
      el("span", { class: "hint" }, "Pinch or use + to zoom. Tap a place for details.")),
    placeChips,
    detail,
    legend,
    areaNotes,
    el("p", { class: "muted small cmap-credit" },
      conflict.areas.length
        ? "Shaded areas are rough outlines for orientation, not exact front lines. "
        : "This conflict has no clear lines of control to draw, so the map shows places only. ",
      "Borders from Natural Earth. ",
      el("button", { type: "button", class: "link-button", onclick: onShowOnGlobe }, "Show on the globe")),
  );

  // ----- Sides -----
  const sides = el("section", { class: "conflict-section" },
    el("h3", { class: "section-title" }, "Main sides"),
    el("ul", { class: "conflict-sides" },
      conflict.parties.map((p) => el("li", {},
        swatch(p.id), el("strong", {}, p.name), p.note ? el("span", { class: "muted" }, ` · ${p.note}`) : null))),
  );

  // ----- Figures -----
  const figures = conflict.figures?.length
    ? el("section", { class: "conflict-section" },
      el("h3", { class: "section-title" }, "Key figures"),
      el("ul", { class: "conflict-figures" },
        conflict.figures.map((f) => el("li", { class: "card" },
          el("p", { class: "figure-value" }, f.value),
          el("p", { class: "figure-label" }, f.label),
          el("p", { class: "muted small" }, `According to ${f.claimed_by}. `, f.note ? `${f.note} ` : "", cites([f.source_id]))))))
    : null;

  // ----- Updates -----
  const updates = el("section", { class: "conflict-section" },
    el("h3", { class: "section-title" }, "Latest updates"),
    el("ol", { class: "conflict-updates" },
      [...conflict.updates]
        .sort((a, b) => (a.date < b.date ? 1 : -1))
        .map((u) => el("li", { class: "card update" },
          el("p", { class: "update-date small" },
            el("time", { datetime: u.date }, formatDate(u.date)),
            u.disputed ? el("span", { class: "badge badge-disputed" }, "Disputed") : null),
          el("h4", { class: "update-title" }, u.title),
          el("p", {}, u.summary),
          u.accounts?.length
            ? el("ul", { class: "accounts", "aria-label": "What each side says" },
              u.accounts.map((a) => el("li", { class: a.side ? `account side-${parties.get(a.side)?.color || "neutral"}` : "account side-neutral" },
                el("p", { class: "account-who small" },
                  a.side ? swatch(a.side) : el("span", { class: "swatch side-neutral", "aria-hidden": "true" }),
                  el("strong", {}, a.who),
                  el("span", { class: "muted" }, a.side ? ` · ${parties.get(a.side)?.name || a.side} side` : " · Independent or other")),
                el("p", { class: "account-claim" }, a.claim),
                el("p", { class: "small" }, cites([a.source_id])))))
            : null,
          u.places?.filter((p) => placeNames.has(p)).length
            ? el("ul", { class: "chip-row", "aria-label": "Show on the map" },
              u.places.filter((p) => placeNames.has(p)).map((name) => el("li", {},
                el("button", {
                  type: "button",
                  class: "chip chip-small chip-place",
                  onclick: () => {
                    figure.scrollIntoView({ block: "start", behavior: scrollBehavior() });
                    map.focus(name);
                  },
                }, name))))
            : null,
          el("p", { class: "small" }, cites(u.source_ids))))),
  );

  // ----- Sources -----
  const sourceList = el("section", { class: "conflict-section" },
    el("h3", { class: "section-title" }, "Sources"),
    el("ul", { class: "conflict-sources small" },
      conflict.sources.map((s) => el("li", {},
        s.url ? el("a", { href: s.url, target: "_blank", rel: "noopener" }, s.name) : el("strong", {}, s.name),
        s.date ? ` · ${formatDate(s.date)}` : "",
        s.title ? el("span", { class: "muted" }, ` · ${s.title}`) : null,
        el("span", { class: "source-tags" },
          s.origin ? el("span", { class: "badge" }, s.origin) : null,
          s.side ? el("span", { class: `badge badge-side side-${parties.get(s.side)?.color || "neutral"}` }, `${parties.get(s.side)?.name || s.side} side`) : null)))),
  );

  // ----- Caveats -----
  const caveats = conflict.caveats?.length
    ? el("section", { class: "conflict-section" },
      el("h3", { class: "section-title" }, "Keep in mind"),
      el("ul", { class: "conflict-caveats muted" }, conflict.caveats.map((c) => el("li", {}, c))))
    : null;

  view.replaceChildren(
    el("article", { class: "conflict" },
      header,
      el("p", {}, conflict.summary),
      figure,
      sides,
      figures,
      updates,
      sourceList,
      caveats),
  );

  // The map is built after the article is on the page, so it knows its size.
  const map = createConflictMap(mapBox, { conflict, basemap, onPlace: showPlace });
  return map;
}

function usedKinds(places) {
  const order = ["contested", "strike", "city"];
  const used = new Set(places.map((p) => p.kind || "city"));
  return order.filter((k) => used.has(k));
}
