// Search box and topic chips for the News tab.
//
// Topics come from settings.json (news.topics). Each one groups a few
// news sections, like "World" for Europe, Africa and the rest. A fork
// without topics gets one chip per section instead.
//
// Filtering only hides cards, so it's instant and keeps any card you
// opened. It runs again whenever the stories are redrawn (fresh data), so
// your search stays in place.

import { el } from "./dom.js";

// The extra chip for stories marked "New" since your last visit (js/seen.js).
const NEW = "__new";

function topicList(topics, categories) {
  if (topics && topics.length) return topics;
  return categories.map((c) => ({ id: c.id, label: c.label, categories: [c.id] }));
}

export function createStoryFilter(bar, groups, { topics, categories }) {
  const list = topicList(topics, categories);
  let query = "";
  let topic = null; // null means every topic

  const input = el("input", {
    type: "search",
    class: "story-search",
    id: "story-search",
    placeholder: "Search stories",
    autocomplete: "off",
    enterkeyhint: "search",
  });
  const count = el("p", { class: "filter-count muted small", "aria-live": "polite" });
  const chips = new Map();
  const chip = (id, label) => {
    const button = el("button", { type: "button", class: "chip", "aria-pressed": String(id === topic), onclick: () => pick(id) }, label);
    chips.set(id, button);
    return el("li", {}, button);
  };

  bar.replaceChildren(
    el("label", { class: "visually-hidden", for: "story-search" }, "Search stories"),
    input,
    el("ul", { class: "chip-row filter-chips", "aria-label": "Topics" },
      chip(null, "All"),
      chip(NEW, "New"),
      list.map((t) => chip(t.id, t.label)),
    ),
    count,
  );

  function pick(id) {
    topic = id;
    for (const [key, button] of chips) button.setAttribute("aria-pressed", String(key === topic));
    apply();
  }

  input.addEventListener("input", () => {
    query = input.value.trim().toLowerCase();
    apply();
  });

  // Shows the cards that match, hides the rest, and hides empty sections.
  function apply() {
    // The "New" chip only shows while there are new stories.
    const anyNew = Boolean(groups.querySelector(".story.is-new"));
    chips.get(NEW).parentElement.hidden = !anyNew;
    if (topic === NEW && !anyNew) {
      topic = null;
      for (const [key, button] of chips) button.setAttribute("aria-pressed", String(key === topic));
    }
    const wanted = topic === null || topic === NEW ? null : new Set(list.find((t) => t.id === topic)?.categories || []);
    const words = query.split(/\s+/).filter(Boolean);
    let shown = 0;
    let total = 0;
    for (const card of groups.querySelectorAll(".story")) {
      total += 1;
      const text = card.textContent.toLowerCase();
      const match = (!wanted || wanted.has(card.dataset.category))
        && (topic !== NEW || card.classList.contains("is-new"))
        && words.every((w) => text.includes(w));
      card.hidden = !match;
      if (match) shown += 1;
    }
    for (const section of groups.querySelectorAll(".story-group")) {
      section.hidden = !section.querySelector(".story:not([hidden])");
    }
    const filtering = topic !== null || words.length;
    count.textContent = !filtering
      ? ""
      : shown === 0
        ? "No stories match. Try another word or topic."
        : `${shown} of ${total} stories`;
  }

  function clear() {
    input.value = "";
    query = "";
    pick(null);
  }

  // A pin or link that opens a story hidden by the filter clears the filter first.
  document.addEventListener("story:open", (event) => {
    const card = document.getElementById(`story-${event.detail}`);
    if (card && card.hidden) clear();
  });

  return { apply, clear };
}
