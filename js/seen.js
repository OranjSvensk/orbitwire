// "New since your last visit" marks on story cards.
//
// The ids of the stories you've had on screen are saved in this browser's
// localStorage (on this device only, nothing is sent anywhere). Next time,
// any story that wasn't on that list gets a "New" badge. Stories that show
// up through a refresh while the page is open count as new too.
// Your very first visit marks nothing, since everything would be new.

const STORAGE_KEY = "orbitwire-seen-stories";
const KEEP = 600; // enough ids for a few days of stories

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(saved) ? saved : null;
  } catch {
    return null;
  }
}

// What was saved before this visit started. It stays the same while the
// page is open, so a refresh compares against your last visit too.
const before = load();
const beforeSet = before ? new Set(before) : null;

// Adds a "New" badge to each unseen card and returns how many it marked.
export function markNewStories(stories) {
  let count = 0;
  for (const story of stories) {
    if (!beforeSet || beforeSet.has(story.id)) continue;
    const card = document.getElementById(`story-${story.id}`);
    const title = card?.querySelector(".story-title");
    if (!title || card.classList.contains("is-new")) continue;
    card.classList.add("is-new");
    title.prepend(Object.assign(document.createElement("span"), {
      className: "new-badge",
      textContent: "New",
    }), " ");
    count += 1;
  }

  // Remember everything on screen now, newest first, without growing forever.
  const ids = [...stories.map((s) => s.id), ...(load() || [])];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...new Set(ids)].slice(0, KEEP)));
  } catch {
    // Private browsing can block storage. The marks just won't carry over.
  }

  return count;
}
