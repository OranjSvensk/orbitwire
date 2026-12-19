// The satellite view beside the globe, for local stories.
//
// It starts as the light drawn map from js/local-map.js, so there's always
// something there. Once the card comes near the screen it downloads Leaflet
// (assets/vendor/leaflet/, a small map library) and swaps in real satellite
// pictures with a pin for each local story and a name for each town.
//
// Imagery: USGS The National Map. It's made by the US government, so it's
// public domain, free for any site, and needs no account or key. It covers
// the United States only. If it doesn't answer, the map tries EOX's
// Sentinel-2 cloudless pictures of 2016 next (worldwide, coarser, free with
// credit under CC BY 4.0). A fork can point at other tiles with
// "local.satellite" in settings.json:
//
//   "satellite": {
//     "imagery": "https://…/{z}/{y}/{x}",     picture tiles
//     "labeled": "https://…/{z}/{y}/{x}",     the same with roads and names (optional)
//     "attribution": "Imagery: …",            plain text credit, shown on the map
//     "attribution_url": "https://…",         where the credit links to
//     "max_zoom": 16                          the closest zoom the tiles have
//   }
//
// Set "local.satellite" to false to keep the drawn map.
//
// If the tiles don't load (offline, blocked, or outside their area), the
// drawn map comes back on its own. Phones with Data Saver on keep the drawn
// map and get a button to load the pictures when they want them.

import { el } from "./dom.js";
import { createLocalMap } from "./local-map.js";
import { prefersLite } from "./globe.js";

const USGS = "https://basemap.nationalmap.gov/arcgis/rest/services";
const SOURCES = [
  {
    imagery: `${USGS}/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}`,
    labeled: `${USGS}/USGSImageryTopo/MapServer/tile/{z}/{y}/{x}`,
    attribution: "Imagery: USGS The National Map",
    attribution_url: "https://www.usgs.gov/programs/national-geospatial-program/national-map",
    max_zoom: 16,
  },
  {
    // The 2016 layer is the one under CC BY 4.0. Later years are non-commercial only.
    imagery: "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg",
    attribution: "Sentinel-2 cloudless 2016 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016), CC BY 4.0",
    attribution_url: "https://s2maps.eu",
    max_zoom: 14,
  },
];
const LABELS_KEY = "orbitwire-satellite-labels";

let leafletPromise = null;

// Adds Leaflet's script and styles to the page once, and waits for them.
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletPromise) {
    leafletPromise = new Promise((resolve, reject) => {
      document.head.append(el("link", { rel: "stylesheet", href: "assets/vendor/leaflet/leaflet.css" }));
      const script = el("script", { src: "assets/vendor/leaflet/leaflet.js" });
      script.onload = () => (window.L ? resolve(window.L) : reject(new Error("Leaflet didn't start")));
      script.onerror = () => reject(new Error("Couldn't load Leaflet"));
      document.head.append(script);
    });
    leafletPromise.catch(() => (leafletPromise = null));
  }
  return leafletPromise;
}

// Stories in the same town would sit on one spot. Spread them round it in
// a small circle so each pin can be tapped.
function spread(pins) {
  const byPlace = new Map();
  for (const pin of pins) {
    const key = `${pin.lat.toFixed(3)},${pin.lon.toFixed(3)}`;
    if (!byPlace.has(key)) byPlace.set(key, []);
    byPlace.get(key).push(pin);
  }
  const out = [];
  for (const list of byPlace.values()) {
    list.forEach((pin, i) => {
      if (list.length === 1) return out.push({ ...pin });
      const angle = (i / list.length) * 2 * Math.PI;
      const r = 0.006 + 0.0015 * list.length; // degrees, a few hundred metres
      out.push({ ...pin, lat: pin.lat + r * Math.sin(angle), lon: pin.lon + (r * Math.cos(angle)) / Math.cos((pin.lat * Math.PI) / 180) });
    });
  }
  return out;
}

export function createLocalSatellite(container, { places = [], pins = [], onSelect, settings } = {}) {
  // The drawn map first: it's instant and works offline.
  createLocalMap(container, { places, pins, onSelect });
  const sources = settings === false ? [] : settings ? [settings] : SOURCES;
  let sourceIndex = 0;
  let config = sources[0];
  const points = [...places, ...pins];
  if (!config || !config.imagery || points.length === 0) return { destroy() {} };

  let map = null;
  let destroyed = false;
  let watcher = null;
  let note = null;

  function showNote(text, button) {
    note?.remove();
    note = el("p", { class: "satellite-note" }, text, button);
    container.after(note);
  }

  function backToDrawnMap(reason) {
    map?.remove();
    map = null;
    container.classList.remove("is-satellite");
    createLocalMap(container, { places, pins, onSelect });
    showNote(reason, el("button", { class: "link-button", type: "button", onclick: start }, "Try again"));
  }

  // The current source isn't answering: try the next one, then the drawn map.
  function nextSource(L) {
    if (sourceIndex + 1 < sources.length) {
      map?.remove();
      map = null;
      sourceIndex += 1;
      config = sources[sourceIndex];
      build(L);
    } else {
      backToDrawnMap("Satellite pictures aren't loading right now, so this is the drawn map.");
    }
  }

  async function start() {
    note?.remove();
    note = null;
    sourceIndex = 0;
    config = sources[0];
    let L;
    try {
      L = await loadLeaflet();
    } catch {
      if (!destroyed) backToDrawnMap("The satellite view couldn't load, so this is the drawn map.");
      return;
    }
    if (destroyed || map) return;
    build(L);
  }

  function build(L) {
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const holder = el("div", { class: "satellite-map", role: "region", "aria-label": `Satellite map of ${places.map((p) => p.name).join(", ")}, with a pin for each local story` });
    container.replaceChildren(holder);
    container.classList.add("is-satellite");

    const maxZoom = Number(config.max_zoom) || 16;
    map = L.map(holder, {
      zoomControl: false,
      attributionControl: true,
      // On phones one finger scrolls the page and two fingers move and
      // zoom the map, so the map never traps the page.
      dragging: !coarse,
      touchZoom: true,
      scrollWheelZoom: false, // handled below, so the page can still scroll
      doubleClickZoom: true,
      keyboard: true,
      zoomSnap: 0.25,
      maxZoom: maxZoom + 2,
    });
    map.attributionControl.setPrefix(false);
    const thisMap = map;

    // Credit for the pictures, as the source asks, plus Leaflet's.
    const credit = el("span", {},
      config.attribution_url ? el("a", { href: config.attribution_url, target: "_blank", rel: "noopener" }, config.attribution) : config.attribution,
      " · ",
      el("a", { href: "https://leafletjs.com", target: "_blank", rel: "noopener" }, "Leaflet"),
    );
    map.attributionControl.addAttribution(credit.outerHTML);

    let useLabels = Boolean(config.labeled);
    try {
      const saved = localStorage.getItem(LABELS_KEY);
      if (saved !== null && config.labeled) useLabels = saved === "on";
    } catch {}

    // Count tiles, to notice when the source isn't answering at all.
    let loaded = 0;
    let failed = 0;
    const tileOptions = { maxNativeZoom: maxZoom, maxZoom: maxZoom + 2, crossOrigin: false, detectRetina: false };
    const makeLayer = (url) => L.tileLayer(url, tileOptions)
      .on("tileload", () => { loaded += 1; })
      .on("tileerror", () => {
        failed += 1;
        if (loaded === 0 && failed === 6 && map === thisMap) nextSource(L);
      });
    let layer = makeLayer(useLabels ? config.labeled : config.imagery).addTo(map);
    const giveUp = setTimeout(() => {
      if (map === thisMap && loaded === 0) nextSource(L);
    }, 12000);
    map.on("unload", () => clearTimeout(giveUp));

    // Town names (only when the pictures don't have their own names).
    const townLayer = L.layerGroup(places.map((place) =>
      L.marker([place.lat, place.lon], {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({ className: "satellite-town", html: "", iconSize: [10, 10] }),
      }).bindTooltip(el("span", {}, place.name), { permanent: true, direction: "right", className: "satellite-town-name", offset: [6, 0] }),
    ));
    if (!useLabels) townLayer.addTo(map);

    // A pin for each local story.
    for (const pin of spread(pins)) {
      const marker = L.marker([pin.lat, pin.lon], {
        title: `${pin.label} (${pin.place})`,
        alt: pin.label,
        riseOnHover: true,
        icon: L.divIcon({ className: "satellite-pin", html: "<span></span>", iconSize: [26, 26] }),
      }).addTo(map);
      // Tooltips take HTML, so hand them an element built from plain text.
      marker.bindTooltip(el("span", {}, pin.label), { direction: "top", offset: [0, -12], className: "satellite-tip" });
      const open = () => onSelect && onSelect(pin.id);
      marker.on("click", open);
      marker.on("keypress", (event) => { if (event.originalEvent.key === "Enter") open(); });
    }

    const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lon]));
    const fit = () => map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12, animate: false });
    fit();

    // Scroll to zoom. At the ends the scroll goes to the page instead.
    holder.addEventListener("wheel", (event) => {
      const zoom = map.getZoom();
      if (event.deltaY > 0 && zoom <= map.getMinZoom() + 0.01) return;
      if (event.deltaY < 0 && zoom >= map.getMaxZoom() - 0.01) return;
      event.preventDefault();
      map.setZoomAround(map.mouseEventToContainerPoint(event), zoom - Math.sign(event.deltaY) * 0.5, { animate: true });
    }, { passive: false });
    // Keep zooming out from going wider than the whole region.
    map.setMinZoom(Math.max(map.getZoom() - 3, 3));

    // Our own buttons, matching the globe's.
    const zoomIn = el("button", { class: "globe-button", type: "button", "aria-label": "Zoom in", title: "Zoom in", onclick: () => map.zoomIn(1) }, "+");
    const zoomOut = el("button", { class: "globe-button", type: "button", "aria-label": "Zoom out", title: "Zoom out", onclick: () => map.zoomOut(1) }, "−");
    const home = el("button", { class: "globe-button globe-button-home satellite-home", type: "button", "aria-label": "Back to the whole area", title: "Back to the whole area", onclick: () => map.flyToBounds(bounds, { padding: [36, 36], maxZoom: 12, duration: 0.6 }) });
    const updateButtons = () => {
      zoomIn.disabled = map.getZoom() >= map.getMaxZoom() - 0.01;
      zoomOut.disabled = map.getZoom() <= map.getMinZoom() + 0.01;
    };
    map.on("zoomend", updateButtons);
    updateButtons();

    const labelsButton = config.labeled ? el("button", {
      class: "globe-look satellite-labels",
      type: "button",
      "aria-pressed": String(useLabels),
      onclick: () => {
        useLabels = !useLabels;
        try { localStorage.setItem(LABELS_KEY, useLabels ? "on" : "off"); } catch {}
        map.removeLayer(layer);
        layer = makeLayer(useLabels ? config.labeled : config.imagery).addTo(map);
        layer.bringToBack();
        if (useLabels) map.removeLayer(townLayer); else townLayer.addTo(map);
        labelsButton.setAttribute("aria-pressed", String(useLabels));
        labelsButton.textContent = useLabels ? "Roads & names" : "Photo only";
      },
    }, useLabels ? "Roads & names" : "Photo only") : null;

    // Leaflet stops clicks on its own controls reaching the map; do the
    // same for ours so a tap on + doesn't also count as a map tap.
    const overlay = el("div", { class: "globe-controls satellite-controls", role: "group", "aria-label": "Zoom" }, zoomIn, zoomOut, home);
    L.DomEvent.disableClickPropagation(overlay);
    L.DomEvent.disableScrollPropagation(overlay);
    container.append(overlay);
    if (labelsButton) {
      L.DomEvent.disableClickPropagation(labelsButton);
      container.append(labelsButton);
    }
    if (coarse) container.append(el("p", { class: "satellite-hint" }, "Two fingers to move and zoom"));

    // The card can change size (the phone turning, the window resizing).
    const sizeWatcher = new ResizeObserver(() => map && map.invalidateSize());
    sizeWatcher.observe(container);
    map.on("unload", () => sizeWatcher.disconnect());
  }

  // Wait until the card is near the screen, so the page loads fast.
  if (prefersLite()) {
    showNote("Satellite view is off to save data.", el("button", { class: "link-button", type: "button", onclick: start }, "Show it"));
  } else {
    watcher = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      watcher.disconnect();
      watcher = null;
      start();
    }, { rootMargin: "300px" });
    watcher.observe(container);
  }

  return {
    destroy() {
      destroyed = true;
      watcher?.disconnect();
      note?.remove();
      map?.remove();
      map = null;
      container.classList.remove("is-satellite");
    },
  };
}
