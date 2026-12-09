// The feed page: builds the feed from the extension's stored data and shows it.
//
// It only reads storage. Opens and refreshes go to the background script, which keeps the
// data. When new data arrives, the page shows it at once if you have not started scrolling
// (or are away); otherwise it offers a link.

import { ext } from "./lib/compat.js";
import { buildFeed } from "./lib/build.js";
import { renderApp, stamp } from "./lib/render.js";
import { loadData, watchedIds } from "./lib/store.js";

const STALE_MS = 60 * 60 * 1000;
const app = document.getElementById("app");
let seen = new Set();
let moveLater = false;
let lastFetch = null;
let refreshing = false;

async function show() {
  const data = await loadData(ext.storage.local);
  const now = new Date();
  const feed = buildFeed(data, now);
  seen = new Set(feed.watched);
  lastFetch = data.lastFetch;
  app.innerHTML = renderApp(feed, now, { embedded: document.documentElement.classList.contains("embed") });
  currentNav = null;
  paint();
  showLogos();
  showStatus();
  spy();
}

function showStatus(text) {
  const status = document.getElementById("status");
  if (status) status.textContent = text || (lastFetch ? `Updated ${stamp(new Date(lastFetch))}` : "Not updated yet");
}

function stale() {
  return !lastFetch || Date.now() - Date.parse(lastFetch) >= STALE_MS;
}

// Ask the background to read the feeds when the data is older than an hour.
async function refreshIfStale() {
  if (refreshing || !stale()) return;
  refreshing = true;
  showStatus("Updating…");
  const result = await ext.runtime.sendMessage({ type: "refresh" }).catch((error) => ({ error: String(error) }));
  refreshing = false;
  showStatus(result && result.error ? `Could not update: ${result.error}` : "");
}

// New feed data: show it now if that moves nothing you are looking at, else offer it.
function newData() {
  if (document.hidden || scrollY < 40) {
    show();
    return;
  }
  const notice = document.getElementById("notice");
  notice.innerHTML = 'New videos are ready. <button type="button" id="show-new">Show them</button>';
  notice.hidden = false;
}

// Videos watched elsewhere (the history page sync): grey them now, move them later.
function newWatches(watches) {
  const fresh = [...watchedIds(watches)].filter((id) => !seen.has(id));
  fresh.forEach((id) => seen.add(id));
  document.querySelectorAll(".entry").forEach((entry) => {
    if (fresh.includes(entry.dataset.id)) entry.classList.add("seen");
  });
  if (fresh.length) moveLater = true;
}

// Changes to these keys change the feed itself. A change to "watches" only greys videos.
const FEED_KEYS = ["lastFetch", "lastRun", "topics", "placements", "subscriptions", "settings"];

ext.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (FEED_KEYS.some((key) => key in changes)) newData();
  else if (changes.watches) newWatches(changes.watches.newValue || []);
});

// Move watched videos into their section's closed "Watched" group, and update the counts.
function paint() {
  document.querySelectorAll(".view").forEach((view) => {
    const watched = view.querySelector(".watched");
    view.querySelectorAll(".list .entry").forEach((entry) => {
      if (seen.has(entry.dataset.id)) watched.appendChild(entry);
    });
    const done = watched.querySelectorAll(".entry").length;
    watched.classList.toggle("empty", done === 0);
    watched.querySelector(".wn").textContent = done;
    const left = view.querySelectorAll(".list .entry").length;
    document.querySelectorAll(`[data-view="${view.id}"] .n`).forEach((n) => { n.textContent = left; });
  });
}

// ---- Scrolling. The rail (laptop) and the chips (phone) show where you are, and jump on click.
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
let currentNav = null;
let lockUntil = 0;
let ticking = false;

function keepVisible(item) {
  const box = item.parentElement;
  if (box.classList.contains("chips")) {
    box.scrollTo({ left: item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2, behavior: still ? "auto" : "smooth" });
  } else if (item.offsetTop < box.scrollTop || item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight) {
    box.scrollTo({ top: item.offsetTop - box.clientHeight / 2 });
  }
}

function markNav(id) {
  if (id === currentNav) return;
  currentNav = id;
  document.querySelectorAll("[data-view]").forEach((link) => {
    const on = link.dataset.view === id;
    link.classList.toggle("on", on);
    if (on && link.offsetParent) keepVisible(link);
  });
}

function spy() {
  ticking = false;
  if (Date.now() < lockUntil) return;
  const views = document.querySelectorAll(".view");
  if (!views.length) return;
  const chips = document.querySelector(".chips");
  const offset = (chips && chips.offsetParent ? chips.offsetHeight : 0) + 40;
  let id = views[0].id;
  views.forEach((view) => { if (view.getBoundingClientRect().top <= offset) id = view.id; });
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) id = views[views.length - 1].id;
  markNav(id);
}

// While a jump scrolls smoothly, the rail stays on the target instead of flickering through.
function goTo(id, smooth = !still) {
  const target = document.getElementById(id);
  if (!target) return;
  markNav(id);
  lockUntil = Date.now() + (smooth ? 900 : 0);
  target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  history.replaceState(null, "", "#" + id);
}

addEventListener("scroll", () => {
  if (!ticking) {
    ticking = true;
    requestAnimationFrame(spy);
  }
}, { passive: true });

// Grey an opened video at once, but move it under "Watched" only while the page is out of
// view, so nothing jumps while you look.
function markSeen(row) {
  const entry = row.closest(".entry");
  const id = entry.dataset.id;
  seen.add(id);
  document.querySelectorAll(`.entry[data-id="${id}"]`).forEach((e) => e.classList.add("seen"));
  moveLater = true;
  ext.runtime.sendMessage({ type: "opened", video_id: id, channel_id: entry.dataset.channel }).catch(() => {});
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden && moveLater) {
    moveLater = false;
    paint();
  }
  if (!document.hidden) refreshIfStale();
});

// Touch: show the press only after the finger rests 90ms. Moving more than 10px (a scroll)
// cancels it, so scrolling never flashes rows.
let pressTimer = null;
let pressed = null;
let startX = 0;
let startY = 0;

function release() {
  clearTimeout(pressTimer);
  if (pressed) {
    pressed.classList.remove("pressing");
    pressed = null;
  }
}

document.addEventListener("touchstart", (e) => {
  const target = e.target.closest(".row, .chip");
  if (!target) return;
  release();
  startX = e.touches[0].clientX;
  startY = e.touches[0].clientY;
  pressTimer = setTimeout(() => { target.classList.add("pressing"); pressed = target; }, 90);
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  const t = e.touches[0];
  if (Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10) release();
}, { passive: true });
document.addEventListener("touchend", release, { passive: true });
document.addEventListener("touchcancel", release, { passive: true });

document.addEventListener("click", (e) => {
  if (e.target.closest("#show-new")) {
    show();
    return;
  }
  const link = e.target.closest("a[data-view]");
  if (link) {
    e.preventDefault();
    goTo(link.dataset.view);
    return;
  }
  const row = e.target.closest(".row");
  if (row) markSeen(row);
});
document.addEventListener("auxclick", (e) => {
  const row = e.target.closest(".row");
  if (row && e.button === 1) markSeen(row);
});

// A logo that does not load becomes the channel's first letter.
document.addEventListener("error", (e) => {
  const box = e.target.tagName === "IMG" && e.target.closest(".logo");
  if (box) box.textContent = box.dataset.letter || "";
}, true);
// Fade each logo in when it arrives. Logos already loaded show at once.
document.addEventListener("load", (e) => {
  if (e.target.tagName === "IMG") e.target.classList.add("loaded");
}, true);

function showLogos() {
  document.querySelectorAll(".logo img").forEach((img) => {
    if (img.complete && img.naturalWidth) img.classList.add("loaded");
  });
}

await show();
if (location.hash.length > 1) goTo(location.hash.slice(1), false);
refreshIfStale();
