// Loads the JSON files the page is built from.
// All paths are relative, so the site works at any address,
// including https://<user>.github.io/orbitwire/ on GitHub Pages.

export async function loadJSON(path) {
  // "no-cache" asks the browser to check for a newer file each visit,
  // so new data from the live layer shows up without a hard refresh.
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`Couldn't load ${path} (${response.status})`);
  }
  return response.json();
}

// Like loadJSON, but returns a fallback instead of failing.
// Handy for files that a fresh fork might not have yet.
export async function loadOptional(path, fallback) {
  try {
    return await loadJSON(path);
  } catch (error) {
    console.warn(error.message);
    return fallback;
  }
}
