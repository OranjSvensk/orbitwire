// "Same story, different lens": how outlets in different parts of the
// world headlined the day's biggest story, side by side.
//
// The AI pass picks the story and fills news.lens in data/ai/today.json
// (format in docs/data-format.md). Each headline is quoted exactly as the
// outlet ran it, with a link, so you can read the whole piece. The
// "What's different" notes point out differences in emphasis and facts,
// and never say which outlet is right.

import { el } from "./dom.js";
import { formatTime } from "./format.js";
import { safeUrl, sourceLine } from "./ai.js";

function headlineCard(item, timeZone) {
  const url = item.url && safeUrl(item.url);
  const quote = el("q", { class: "lens-quote" }, item.headline);
  return el("li", { class: "lens-item" },
    el("p", { class: "lens-region" }, item.region),
    el("p", { class: "lens-outlet" },
      item.outlet,
      item.based_in && el("span", { class: "muted" }, ` · ${item.based_in}`),
    ),
    url ? el("a", { class: "lens-link", href: url, target: "_blank", rel: "noopener" }, quote) : quote,
    (item.leads_with || item.published_at || item.via) && el("p", { class: "lens-meta muted" },
      [
        item.leads_with && `Leads with ${item.leads_with}`,
        item.published_at && formatTime(item.published_at, timeZone),
        item.via && `via ${item.via}`,
      ].filter(Boolean).join(" · "),
    ),
  );
}

export function renderLens(container, { day, timeZone }) {
  const lens = day?.news?.lens;
  if (!lens || !(lens.headlines || []).length) {
    container.replaceChildren();
    container.hidden = true;
    return;
  }
  container.hidden = false;
  container.replaceChildren(
    el("article", { class: "card ai-card lens" },
      el("p", { class: "ai-kicker" }, "Same story, different lens"),
      el("h2", { class: "ai-headline" }, lens.story),
      lens.why && el("p", { class: "ai-when" }, lens.why),
      el("ul", { class: "lens-grid", "aria-label": "Headlines by region" },
        lens.headlines.map((item) => headlineCard(item, timeZone))),
      (lens.differences || []).length > 0 && el("div", { class: "lens-differences" },
        el("h3", { class: "ai-subtitle" }, "What's different"),
        el("ul", { class: "ai-points" },
          lens.differences.map((d) => el("li", {}, el("p", {}, d.text), sourceLine(d.sources)))),
      ),
      el("p", { class: "muted small lens-note" },
        "Headlines are quoted as each outlet ran them. Orbitwire shows the differences and doesn't take a side."),
    ),
  );
}
