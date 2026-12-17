// The setup guide page (setup.html). It only needs the dark mode switch;
// everything else on the page is plain HTML.

import { initTheme } from "./theme.js";

initTheme(document.getElementById("theme-toggle"));
