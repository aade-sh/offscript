// On youtube.com: adds "Offscript" to YouTube's left menu, in the list with Home, and
// shows the feed inside YouTube at /feed/offscript, where YouTube itself has no page.
//
// The feed is the extension's own feed page in a frame, so YouTube's styles and scripts and
// the feed stay apart. Only the menu entry and the frame are added to YouTube's page, with
// plain DOM calls. When YouTube changes its page, the worst case is no menu entry.
(function () {
  "use strict";

  const ext = globalThis.browser ?? globalThis.chrome;
  const ROUTE = "/feed/offscript";
  const LABEL = "Offscript";
  const FRAME = "offscript-frame";
  const ENTRY = "offscript-entry";
  const SVG = "http://www.w3.org/2000/svg";

  // The menu entry copies the look of YouTube's own entries. Its text colour is copied from
  // the Subscriptions entry next to it (see matchColour), and its highlight is made from that
  // colour, so it follows YouTube's light and dark themes.
  const CSS = `
.${ENTRY} { display: flex; align-items: center; gap: 24px; box-sizing: border-box; width: 100%; height: 40px;
  padding: 0 12px; border-radius: 10px; color: inherit; text-decoration: none;
  font-family: "Roboto", "Arial", sans-serif; font-size: 1.4rem; line-height: 2rem; font-weight: 400; }
.${ENTRY}:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
.${ENTRY}.active { background: color-mix(in srgb, currentColor 10%, transparent); font-weight: 500; }
.${ENTRY} svg { flex: none; width: 24px; height: 24px; }
.${ENTRY}.mini { flex-direction: column; justify-content: center; gap: 6px; width: 64px; height: auto;
  padding: 16px 0 14px; font-size: 1rem; line-height: 1.4rem; }
html.offscript-route ytd-page-manager#page-manager > :not(#${FRAME}) { display: none !important; }
#${FRAME} { display: block; width: 100%; height: calc(100vh - var(--ytd-masthead-height, 56px)); border: 0; }`;

  const onRoute = () => location.pathname === ROUTE;

  function addStyle() {
    if (document.getElementById(`${ENTRY}-style`)) return;
    const style = Object.assign(document.createElement("style"), { id: `${ENTRY}-style`, textContent: CSS });
    (document.head || document.documentElement).append(style);
  }

  // The icon: stacked cards with a play mark, like the add-on's icon, in one colour.
  function icon() {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const parts = [
      ["path", { d: "M7 4.5h10M5 7.5h14", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round" }],
      ["rect", { x: "3", y: "10.5", width: "18", height: "10", rx: "2.5", fill: "none", stroke: "currentColor", "stroke-width": "1.6" }],
      ["path", { d: "M10.5 13.2v4.6l4-2.3z", fill: "currentColor" }],
    ];
    for (const [tag, attributes] of parts) {
      const part = document.createElementNS(SVG, tag);
      for (const [name, value] of Object.entries(attributes)) part.setAttribute(name, value);
      svg.append(part);
    }
    return svg;
  }

  function entry(mini) {
    const link = Object.assign(document.createElement("a"), { href: ROUTE, title: LABEL, className: ENTRY + (mini ? " mini" : "") });
    link.append(icon(), Object.assign(document.createElement("span"), { textContent: LABEL }));
    return link;
  }

  // Put the entry in the list that holds Home: after Subscriptions when that list has it
  // (signed out, and the narrow menu), else at the end (signed in, where Subscriptions is a
  // heading over your channels). Full menu and narrow menu both.
  function addEntries() {
    place("ytd-guide-renderer", "ytd-guide-entry-renderer", false);
    place("ytd-mini-guide-renderer", "ytd-mini-guide-entry-renderer", true);
    document.querySelectorAll(`.${ENTRY}`).forEach((link) => {
      link.classList.toggle("active", onRoute());
      matchColour(link);
    });
  }

  // The text colour of YouTube's entry just above ours (Subscriptions).
  function matchColour(link) {
    const neighbour = link.previousElementSibling;
    const text = neighbour && (neighbour.querySelector(".title, yt-formatted-string, span") || neighbour);
    const colour = text ? getComputedStyle(text).color : "";
    if (colour && link.style.color !== colour) link.style.color = colour;
  }

  function place(menuTag, entryTag, mini) {
    for (const menu of document.querySelectorAll(menuTag)) {
      const anchor = menu.querySelector(`.${ENTRY}`) ? null : spot(menu, entryTag);
      if (anchor) anchor.after(entry(mini));
    }
  }

  // The YouTube entry to put ours after, or null when the menu is not built yet.
  function spot(menu, entryTag) {
    const home = menu.querySelector(`${entryTag} a[href="/"]`);
    const list = home ? [...home.closest(entryTag).parentElement.children].filter((item) => item.matches(entryTag)) : [];
    const subscriptions = list.find((item) => item.querySelector('a[href="/feed/subscriptions"]'));
    return subscriptions || list[list.length - 1] || null;
  }

  // On our route: hide YouTube's "page not found", and show the feed in its place.
  function showFeed() {
    document.documentElement.classList.toggle("offscript-route", onRoute());
    const frame = document.getElementById(FRAME);
    if (!onRoute()) {
      if (frame) frame.remove();
      return;
    }
    if (document.title !== `${LABEL} - YouTube`) document.title = `${LABEL} - YouTube`;
    const manager = document.querySelector("ytd-page-manager#page-manager");
    if (frame || !manager) return;
    manager.append(Object.assign(document.createElement("iframe"), { id: FRAME, title: LABEL, src: frameUrl() }));
  }

  function frameUrl() {
    const theme = document.documentElement.hasAttribute("dark") ? "dark" : "light";
    return ext.runtime.getURL(`feed.html?embed=1&theme=${theme}`);
  }

  // YouTube builds its page bit by bit and rebuilds parts of it, so check again after changes.
  let queued = false;
  // Each step runs on its own: if YouTube changes its menu, the feed page still works.
  function update() {
    queued = false;
    for (const step of [addStyle, addEntries, showFeed]) {
      try {
        step();
      } catch (error) {
        console.warn("Offscript:", step.name, error);
      }
    }
  }
  function soon() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  }

  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("yt-navigate-finish", soon);
  addEventListener("popstate", soon);
  soon();
})();
