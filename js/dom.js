// Small helpers for building the page.
//
// el("p", { class: "note" }, "Hello") makes <p class="note">Hello</p>.
// Text is always added with textContent, never innerHTML, so a headline
// with odd characters in it can never inject code into the page.

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2), value);
    } else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Same idea for SVG, which needs its own namespace.
const SVG_NS = "http://www.w3.org/2000/svg";

export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined) continue;
    node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Does this person want less motion? Either their phone or computer asks
// for it (the "reduce motion" setting), or they turned on "Calm motion" at
// the bottom of the page (js/motion.js). Read reducedMotion.matches each
// time, since either one can change while the page is open.
export const deviceReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
export const reducedMotion = {
  get matches() {
    return deviceReducedMotion.matches || document.documentElement.dataset.motion === "calm";
  },
};

// "smooth" scrolling, or a plain jump when motion is turned down.
export function scrollBehavior() {
  return reducedMotion.matches ? "auto" : "smooth";
}

// Phone-sized screens, where the News tab stacks into one column.
export const phoneLayout = window.matchMedia("(max-width: 759px)");
