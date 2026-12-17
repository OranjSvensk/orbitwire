// Keeps an open page up to date.
//
// The live layer writes new data about every 30 minutes, but the page only
// loaded it once. This checks the data files every few minutes while the
// page is open (and right away when you come back to the tab). When
// something changed, it shows a small "3 new stories" notice at the bottom
// instead of redrawing the page under your thumb. Tap Show to load it.

const CHECK_EVERY = 5 * 60 * 1000; // five minutes

// A short "fingerprint" of a data set. If it changes, there's something new.
export function fingerprint(data) {
  return [
    data.news?.updated_at,
    data.news?.ai_updated_at,
    data.markets?.updated_at,
    data.aiDay?.written_at,
    data.aiDay?.date,
    (data.archiveIndex?.days || []).length,
  ].join("|");
}

// How many stories in `fresh` weren't in `shown`.
export function countNewStories(shown, fresh) {
  const seen = new Set((shown.news?.stories || []).map((s) => s.id));
  return (fresh.news?.stories || []).filter((s) => !seen.has(s.id)).length;
}

// load(): fetches the data again. shown(): the data on screen now.
// apply(fresh): redraws the page with it. notice: the notice element.
export function watchForUpdates({ load, shown, apply, notice }) {
  const text = notice.querySelector(".refresh-notice-text");
  const showButton = notice.querySelector(".refresh-notice-show");
  const closeButton = notice.querySelector(".refresh-notice-close");
  let waiting = null;        // fresh data that hasn't been shown yet
  let dismissed = null;      // the fingerprint someone closed the notice on
  let checking = false;

  async function showFresh() {
    if (!waiting) return;
    const fresh = waiting;
    waiting = null;
    notice.hidden = true;
    await apply(fresh);
  }

  async function check() {
    if (checking) return;
    checking = true;
    try {
      const fresh = await load();
      const print = fingerprint(fresh);
      if (print === fingerprint(shown()) || print === dismissed) return;
      waiting = fresh;
      const count = countNewStories(shown(), fresh);
      text.textContent = count > 0
        ? `${count} new ${count === 1 ? "story" : "stories"}`
        : "Fresh prices and updates";
      notice.hidden = false;
    } catch (error) {
      // Offline or a hiccup: try again next time.
      console.warn("Couldn't check for new data.", error);
    } finally {
      checking = false;
    }
  }

  showButton.addEventListener("click", showFresh);
  closeButton.addEventListener("click", () => {
    if (waiting) dismissed = fingerprint(waiting);
    waiting = null;
    notice.hidden = true;
  });

  setInterval(() => { if (!document.hidden) check(); }, CHECK_EVERY);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  window.addEventListener("online", check);

  return { check };
}
