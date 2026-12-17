// Globe first on phones.
//
// On a wide screen the briefing sits above the globe and the local map.
// On a phone that pushes the globe a long scroll down, so there the
// briefing moves to just under the maps instead. It moves in the page
// itself (not only how it looks), so screen readers and the Tab key
// follow the same order you see.

import { phoneLayout } from "./dom.js";

export function globeFirstOnPhones(briefing, maps) {
  if (!briefing || !maps) return;
  const place = () => {
    if (phoneLayout.matches) maps.after(briefing);
    else maps.before(briefing);
  };
  place();
  phoneLayout.addEventListener("change", place);
}
