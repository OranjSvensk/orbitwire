// The Archive tab: the Saturday weekly report and every past day's
// briefing, markets brief and picks.
//
// data/archive/index.json lists what exists:
//   { "days": ["2026-12-17", ...], "weekly_reports": ["2026-12-19", ...] }
// newest first. Each day's AI file is data/archive/<date>/ai.json and each
// weekly report is data/archive/weekly/<date>.json. Files load only when
// they're picked, so a long archive stays quick.

import { el } from "./dom.js";
import { loadOptional } from "./data.js";
import { formatDate, formatChange, formatPrice } from "./format.js";
import { sectionList, sourceLine, pickItem, todayIn } from "./ai.js";

function chipRow(dates, label, onPick) {
  const chips = new Map();
  const row = el("ul", { class: "chip-row", "aria-label": label },
    dates.map((date) => {
      const chip = el("button", { type: "button", class: "chip", "aria-pressed": "false", onclick: () => onPick(date) }, formatDate(date));
      chips.set(date, chip);
      return el("li", {}, chip);
    }),
  );
  return {
    row,
    mark(date) {
      for (const [d, chip] of chips) chip.setAttribute("aria-pressed", String(d === date));
    },
  };
}

// The next Saturday on or after today, for the "first report" note.
function nextSaturday(timeZone) {
  const today = new Date(`${todayIn(timeZone)}T12:00:00Z`);
  today.setUTCDate(today.getUTCDate() + ((6 - today.getUTCDay() + 7) % 7));
  return today.toISOString().slice(0, 10);
}

function weeklyView(report, bySymbol) {
  if (!report) return el("p", { class: "muted" }, "Couldn't load this weekly report.");
  const moves = report.markets?.week_moves || [];
  const review = report.picks_review || [];
  return el("article", { class: "card ai-card" },
    el("p", { class: "ai-kicker" },
      `Week of ${formatDate(report.week_start || report.date)} to ${formatDate(report.week_end || report.date)}`),
    report.headline && el("h3", { class: "ai-headline" }, report.headline),
    sectionList(report.sections, { openFirst: true }),
    report.markets?.summary && el("h4", { class: "ai-subtitle" }, "Markets this week"),
    report.markets?.summary && el("p", { class: "ai-summary" }, report.markets.summary),
    sourceLine(report.markets?.sources),
    moves.length > 0 && el("ul", { class: "week-moves" },
      moves.map((m) => el("li", {},
        el("strong", {}, m.symbol),
        el("span", { class: `is-${m.change_pct < 0 ? "down" : "up"}` }, ` ${formatChange(m.to - m.from, m.change_pct)}`),
        el("span", { class: "muted" }, ` ${formatPrice(m.from)} to ${formatPrice(m.to)}`),
      ))),
    review.length > 0 && el("h4", { class: "ai-subtitle" }, "How the week's picks did"),
    review.length > 0 && el("ul", { class: "picks-list" },
      review.map((r) => {
        const now = bySymbol.get(r.symbol)?.price;
        return el("li", { class: "pick" },
          el("div", { class: "pick-top" },
            el("strong", { class: "pick-symbol" }, r.symbol),
            el("span", { class: "muted" }, `Picked ${formatDate(r.picked_on)} at ${formatPrice(r.price_when_picked)}`),
          ),
          typeof r.change_pct === "number" && el("p", { class: `pick-since is-${r.change_pct < 0 ? "down" : "up"}` },
            `By the report: ${formatPrice(r.price_at_report)} (${r.change_pct >= 0 ? "+" : "−"}${Math.abs(r.change_pct).toFixed(2)}%)`),
          r.note && el("p", { class: "pick-reason" }, r.note),
          typeof now === "number" && el("p", { class: "muted small" }, `Now ${formatPrice(now)}`),
        );
      })),
  );
}

function dayView(day, bySymbol) {
  if (!day) return el("p", { class: "muted" }, "Couldn't load this day.");
  const picks = day.markets?.worth_a_closer_look || [];
  return el("div", { class: "archive-day" },
    el("article", { class: "card ai-card" },
      el("p", { class: "ai-kicker" }, `Briefing · ${formatDate(day.date)}`),
      day.news?.headline && el("h3", { class: "ai-headline" }, day.news.headline),
      sectionList(day.news?.sections || [], { openFirst: false }),
    ),
    day.markets?.summary && el("article", { class: "card ai-card" },
      el("p", { class: "ai-kicker" }, `Markets brief · ${formatDate(day.date)}`),
      day.markets.headline && el("h3", { class: "ai-headline" }, day.markets.headline),
      el("p", { class: "ai-summary" }, day.markets.summary),
      sourceLine(day.markets.sources),
    ),
    picks.length > 0 && el("h4", { class: "ai-subtitle" }, "Worth a closer look that day"),
    picks.length > 0 && el("ul", { class: "picks-list" },
      picks.map((p) => pickItem({ ...p, date: day.date }, bySymbol.get(p.symbol)))),
  );
}

export async function renderArchive(refs, { index, timeZone, bySymbol }) {
  const days = index.sample ? [] : index.days || [];
  const weeks = index.sample ? [] : index.weekly_reports || [];

  // ----- Weekly report -----
  if (!weeks.length) {
    refs.weekly.replaceChildren(
      el("p", { class: "muted" }, `The first weekly report arrives Saturday, ${formatDate(nextSaturday(timeZone))}. It sums up the week's news, how the markets moved and how the week's picks did.`),
    );
  } else {
    const view = el("div", {});
    const chips = chipRow(weeks, "Pick a weekly report", showWeek);
    async function showWeek(date) {
      chips.mark(date);
      view.replaceChildren(weeklyView(await loadOptional(`data/archive/weekly/${date}.json`, null), bySymbol));
    }
    refs.weekly.replaceChildren(weeks.length > 1 ? chips.row : "", view);
    showWeek(weeks[0]);
  }

  // ----- Past days -----
  if (!days.length) {
    refs.days.replaceChildren(el("p", { class: "muted" }, "Each day's briefing, markets brief and picks are kept here once the AI pass has run."));
    return;
  }
  const view = el("div", {});
  const chips = chipRow(days, "Pick a day", showDay);
  async function showDay(date) {
    chips.mark(date);
    view.replaceChildren(dayView(await loadOptional(`data/archive/${date}/ai.json`, null), bySymbol));
  }
  refs.days.replaceChildren(chips.row, view);
  // A link like ?day=2026-12-17#archive opens that day.
  const wanted = new URLSearchParams(location.search).get("day");
  showDay(days.includes(wanted) ? wanted : days[0]);
}
