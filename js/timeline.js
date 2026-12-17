// The time slider under the globe: drag back through the last seven days
// and the globe shows that day's stories and conflict updates instead of
// today's.
//
// The days come from data/news-week.json, which the live layer keeps
// (scripts/update_live.py). It starts the day the live layer started, so
// the week fills in as it goes. Conflict pins light up on days that have a
// dated update in data/conflicts/, and stay faded on days that don't. The
// conflict areas on the Conflicts tab have no history, so the slider
// doesn't redraw them.

import { el, reducedMotion } from "./dom.js";

const STEP_MS = 1400; // how long "Play the week" stays on each day

function dayLabel(date, { long = false } = {}) {
  // Noon UTC keeps the date the same in every time zone.
  const day = new Date(`${date}T12:00:00Z`);
  return day.toLocaleDateString("en-US", long
    ? { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }
    : { weekday: "short", timeZone: "UTC" });
}

// Pins for one past day: its stories, plus every conflict pin, faded
// unless that conflict had an update that day.
export function pinsForDay(week, date, conflictPinList) {
  const day = (week.days || []).find((d) => d.date === date);
  const stories = (day?.stories || []).map((story) => ({
    id: `week:${story.id}`,
    label: story.title,
    place: story.place,
    lat: story.lat,
    lon: story.lon,
    url: story.url,
    note: story.source,
  }));
  const updates = (week.conflicts || []).filter((u) => u.date === date);
  const conflicts = conflictPinList.map((pin) => {
    const today = updates.filter((u) => `conflict:${u.conflict}` === pin.id);
    return today.length
      ? { ...pin, label: today.map((u) => u.title).join(" · ") }
      : { ...pin, quiet: true };
  });
  return { pins: [...stories, ...conflicts], storyCount: stories.length, updateCount: updates.length };
}

// Builds the slider in `container`. onDay(date) gets null for "today" (the
// live pins) or a past date like "2026-12-14". Returns { reset(), destroy() }.
export function renderTimeline(container, { week, onDay }) {
  const days = [...(week?.days || [])].reverse(); // oldest first, today last
  if (days.length < 2) {
    container.hidden = true;
    container.replaceChildren();
    return { reset() {}, destroy() {} };
  }

  const last = days.length - 1;
  const counts = (i) => ({
    stories: days[i].stories?.length || 0,
    updates: (week.conflicts || []).filter((u) => u.date === days[i].date).length,
  });

  const title = el("p", { class: "timeline-day", "aria-live": "polite" });
  const detail = el("span", { class: "muted" });
  const input = el("input", {
    type: "range",
    class: "timeline-range",
    min: "0",
    max: String(last),
    step: "1",
    value: String(last),
    "aria-label": "Day shown on the globe",
  });
  const ticks = el("ol", { class: "timeline-ticks", "aria-hidden": "true" },
    days.map((d, i) => el("li", {}, i === last ? "Today" : dayLabel(d.date))));
  const play = el("button", { type: "button", class: "link-button timeline-play" }, "Play the week");

  let shown = last;
  let timer = null;

  function show(i, { announce = true } = {}) {
    shown = i;
    input.value = String(i);
    const label = i === last ? "Today" : dayLabel(days[i].date, { long: true });
    const { stories, updates } = counts(i);
    input.setAttribute("aria-valuetext", label);
    title.replaceChildren(
      label,
      detail,
    );
    detail.textContent = i === last
      ? " · live stories"
      : ` · ${stories} ${stories === 1 ? "story" : "stories"}, ${updates} conflict ${updates === 1 ? "update" : "updates"}`;
    container.classList.toggle("is-past", i !== last);
    if (announce) onDay(i === last ? null : days[i].date);
  }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    play.textContent = "Play the week";
  }

  function start() {
    // Plays from the oldest day up to today, one day at a time.
    let i = shown === last ? 0 : shown;
    show(i);
    play.textContent = "Stop";
    timer = setInterval(() => {
      i += 1;
      show(i);
      if (i >= last) stop();
    }, STEP_MS);
  }

  input.addEventListener("input", () => {
    stop();
    show(Number(input.value));
  });
  play.addEventListener("click", () => (timer === null ? start() : stop()));

  // Playing changes the page on its own, so "Calm motion" hides it.
  const syncMotion = () => {
    play.hidden = reducedMotion.matches;
    if (reducedMotion.matches) stop();
  };
  document.addEventListener("motionchange", syncMotion);
  syncMotion();

  container.replaceChildren(
    el("div", { class: "timeline-head" }, title, play),
    input,
    ticks,
  );
  container.hidden = false;
  show(last, { announce: false });

  return {
    reset() {
      stop();
      if (shown !== last) show(last);
    },
    destroy() {
      stop();
      document.removeEventListener("motionchange", syncMotion);
    },
  };
}
