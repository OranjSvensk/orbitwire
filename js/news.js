// Builds the News tab: story cards grouped by category, plus the pins
// that the globe and the local map show.

import { el, scrollBehavior } from "./dom.js";
import { formatTime } from "./format.js";

const LOCAL_CATEGORIES = ["local", "metro"];

// Turns stories into pins for the maps.
export function storyPins(stories) {
  return stories
    .filter((story) => story.location && typeof story.location.lat === "number")
    .map((story) => ({
      id: story.id,
      label: story.title,
      place: story.location.name,
      lat: story.location.lat,
      lon: story.location.lon,
      local: LOCAL_CATEGORIES.includes(story.category),
    }));
}

function sourceItem(source) {
  // Sources without a link are shown as plain text.
  const name = source.name || "Source";
  return el("li", {}, source.url ? el("a", { href: source.url, target: "_blank", rel: "noopener" }, name) : name);
}

// Which tab a section's stories show on: "news" unless settings.json says
// otherwise (the Tech tab's sections have "tab": "tech").
export function tabOf(category) {
  return category?.tab || "news";
}

export function storyCard(story, timeZone, onLocate) {
  // Stories sent through the inbox say who sent them, like "Added by Gemini".
  const meta = [
    story.location && story.location.name,
    formatTime(story.published_at, timeZone),
    story.contributed_by && `Added by ${story.contributed_by}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const sources = story.sources || [];

  // <details> gives us an expandable card with no extra JavaScript.
  return el("details", { class: "card story", id: `story-${story.id}`, "data-category": story.category || "" },
    el("summary", {},
      el("h3", { class: "story-title" }, story.title),
      el("p", { class: "story-meta" }, meta),
      story.summary && el("p", { class: "story-summary" }, story.summary),
    ),
    el("div", { class: "story-more" },
      story.details && el("p", {}, story.details),
      story.location && onLocate && el("button", { type: "button", class: "link-button", onclick: () => onLocate(story.id) },
        `See ${story.location.name} on the globe`),
      sources.length > 0 && el("p", { class: "muted" }, sources.length === 1 ? "Source" : "Sources"),
      sources.length > 0 && el("ul", { class: "sources" }, sources.map(sourceItem)),
    ),
  );
}

export function renderNews(container, { stories, categories, timeZone, onLocate }) {
  const known = new Set(categories.map((c) => c.id));
  const groups = [
    ...categories,
    { id: "__other", label: "More stories" },
  ];

  const sections = groups
    .map((group) => {
      const inGroup = stories.filter((s) =>
        group.id === "__other" ? !known.has(s.category) : s.category === group.id,
      );
      if (inGroup.length === 0) return null;
      return el("section", { class: "story-group", "aria-labelledby": `group-${group.id}` },
        el("h2", { id: `group-${group.id}` }, group.label),
        el("div", { class: "cards" }, inGroup.map((s) => storyCard(s, timeZone, onLocate))),
      );
    })
    .filter(Boolean);

  container.replaceChildren(
    ...(sections.length ? sections : [el("p", { class: "muted" }, "No stories yet today.")]),
  );
}

// Opens a story card and scrolls to it. Used when a map pin is tapped.
export function openStory(id) {
  // Lets the search filter show the card if it's hidden right now.
  document.dispatchEvent(new CustomEvent("story:open", { detail: id }));
  const card = document.getElementById(`story-${id}`);
  if (!card) return;
  card.open = true;
  card.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  card.classList.add("is-highlighted");
  setTimeout(() => card.classList.remove("is-highlighted"), 1800);
}
