// News / Markets tabs.
// The open tab is kept in the address (#news or #markets), so a link
// can open straight to Markets, and the back button works.

export function initTabs({ onChange } = {}) {
  const tabs = [...document.querySelectorAll('[role="tab"]')];

  function select(tab, { focus = false, updateHash = true } = {}) {
    for (const other of tabs) {
      const selected = other === tab;
      other.setAttribute("aria-selected", String(selected));
      other.tabIndex = selected ? 0 : -1;
      document.getElementById(other.getAttribute("aria-controls")).hidden = !selected;
    }
    if (focus) tab.focus();
    const name = tab.id.replace("tab-", "");
    if (updateHash && location.hash !== `#${name}`) {
      history.replaceState(null, "", `#${name}`);
    }
    if (onChange) onChange(name);
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(tab));
    // Arrow keys move between tabs, as screen reader users expect.
    tab.addEventListener("keydown", (event) => {
      let next = null;
      if (event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
      if (event.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
      if (event.key === "Home") next = tabs[0];
      if (event.key === "End") next = tabs[tabs.length - 1];
      if (next) {
        event.preventDefault();
        select(next, { focus: true });
      }
    });
  });

  function fromHash() {
    const wanted = document.getElementById(`tab-${location.hash.slice(1)}`);
    select(wanted && tabs.includes(wanted) ? wanted : tabs[0], { updateHash: false });
  }

  window.addEventListener("hashchange", fromHash);
  fromHash();

  return { select: (name) => select(document.getElementById(`tab-${name}`)) };
}
