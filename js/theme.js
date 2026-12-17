// Dark mode switch. The choice is saved in localStorage so it sticks
// between visits. A small script in index.html applies it before the
// page paints, and this file handles the button.

const STORAGE_KEY = "orbitwire-theme";

export function initTheme(button) {
  const root = document.documentElement;
  const label = button.querySelector(".theme-toggle-label");
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function apply(theme) {
    root.dataset.theme = theme;
    const isDark = theme === "dark";
    button.setAttribute("aria-pressed", String(isDark));
    if (label) label.textContent = isDark ? "Light mode" : "Dark mode";
    // Colors the phone's browser bar to match.
    if (themeColor) themeColor.setAttribute("content", isDark ? "#171717" : "#F5F5F5");
  }

  apply(root.dataset.theme === "dark" ? "dark" : "light");

  button.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    apply(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private browsing can block storage. The switch still works for this visit.
    }
  });
}
