// The "Calm motion" switch at the bottom of the page.
//
// It stops the globe's spin and pulsing pins, the ticker, the charts that
// draw themselves and smooth scrolling. Phones and computers set to
// "reduce motion" get the calm page on their own, and the switch says so.
// The choice is saved on this device, and a small script in index.html
// applies it before the page paints.

import { deviceReducedMotion } from "./dom.js";

const STORAGE_KEY = "orbitwire-motion";

export function initMotion(button) {
  const root = document.documentElement;

  function show() {
    const byDevice = deviceReducedMotion.matches;
    const calm = byDevice || root.dataset.motion === "calm";
    button.setAttribute("aria-pressed", String(calm));
    button.disabled = byDevice;
    button.textContent = byDevice
      ? "Calm motion is on (your device asks for less motion)"
      : calm ? "Calm motion: on" : "Calm motion: off";
  }

  button.addEventListener("click", () => {
    const calm = root.dataset.motion !== "calm";
    if (calm) root.dataset.motion = "calm";
    else delete root.dataset.motion;
    try {
      localStorage.setItem(STORAGE_KEY, calm ? "calm" : "full");
    } catch {
      // Private browsing can block storage. The switch still works for this visit.
    }
    show();
    // Lets the globe start or stop moving straight away.
    document.dispatchEvent(new Event("motionchange"));
  });

  deviceReducedMotion.addEventListener("change", () => {
    show();
    document.dispatchEvent(new Event("motionchange"));
  });
  show();
}
