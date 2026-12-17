// Makes Orbitwire installable as an app on a phone or computer.
//
//   - registers the service worker (sw.js), which keeps the last loaded
//     data so the site still opens with no connection
//   - shows an "Install" button when the browser says the site can be added
//     to the home screen (Chrome and Edge do; on an iPhone use Share, then
//     "Add to Home Screen")
//   - says "Offline" next to the update time while there's no connection

export function initInstall({ installButton, updated }) {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).then((registration) => {
      // Hand over the list of files this visit loaded, so they're saved for offline use.
      const urls = [location.href.split("#")[0], ...performance.getEntriesByType("resource").map((entry) => entry.name)];
      registration.active?.postMessage({ type: "cache-these", urls });
    }).catch((error) => console.warn("Offline support unavailable.", error));
  }

  let prompt = null;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    prompt = event;
    installButton.hidden = false;
  });
  installButton.addEventListener("click", async () => {
    if (!prompt) return;
    installButton.hidden = true;
    prompt.prompt();
    await prompt.userChoice;
    prompt = null;
  });
  window.addEventListener("appinstalled", () => { installButton.hidden = true; });

  const showConnection = () => updated.classList.toggle("is-offline", !navigator.onLine);
  window.addEventListener("online", showConnection);
  window.addEventListener("offline", showConnection);
  showConnection();
}
