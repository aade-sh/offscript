// Write the feed as one long page: Today first, then one section per topic.
//
// Each video shows its channel's logo. Wide screens get a topic rail on the left, phones
// a row of chips at the top; both follow your scroll and jump on click. Watched videos
// wait in a closed "Watched" group at the end of their section.
//
// Returns HTML text. Every value from YouTube goes through escapeHtml.

import { calmTitle } from "./tidy.js";

const MAX_NAMED_FAILURES = 5;
const TODAY = "today";
const DAY_MS = 86400000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
  "October", "November", "December"];

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

export function slug(topic) {
  return "topic-" + topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// A short chip label: "Places, maps & travel" becomes "Places".
export function shortName(topic) {
  return topic.split(/,| & /)[0];
}

// feed: from buildFeed. now: a Date. Returns the bar and the page body. Embedded in
// YouTube's page (a frame), videos open in the whole tab, like YouTube's own links.
export function renderApp(feed, now, { embedded = false } = {}) {
  const shelves = withoutToday(feed.shelves, feed.today);
  const page = new Page(now, feed.settings, feed.logos || {}, embedded ? "_top" : "_blank");
  const sections = feed.today.length ? page.today(feed.today) : "";
  const main =
    updateNote(feed.lastRun, feed.failing || []) +
    chips(shelves, feed.today.length > 0) +
    '<p class="note" id="notice" hidden></p>' +
    sections +
    shelves.map((shelf) => page.topic(shelf)).join("") +
    ending(shelves.length + feed.today.length);
  const bar =
    '<div class="bar"><b>Offscript</b><span class="side"><span id="status"></span>' +
    '<a href="topics.html">Topics</a><a href="options.html">Settings</a></span></div>';
  return `${bar}<div class="layout">${rail(shelves, feed.today.length > 0)}<main class="main">${main}</main></div>`;
}

function ending(count) {
  if (count) return '<p class="end">You are up to date.</p>';
  return '<p class="end">No videos yet. Open YouTube once while signed in, so the extension can read your ' +
    'subscriptions. Or import a data file in <a href="options.html">Settings</a>.</p>';
}

// On one long page, Today's picks are not listed again in their topic.
function withoutToday(shelves, today) {
  const picked = new Set(today.map((entry) => entry.item.video.id));
  return shelves
    .map((shelf) => ({ ...shelf, items: shelf.items.filter((item) => !picked.has(item.video.id)) }))
    .filter((shelf) => shelf.items.length || shelf.watched.length);
}

// After a run that YouTube slowed down, say so: most channels were not asked at all.
// Otherwise, name the channels that failed, if any.
function updateNote(lastRun, failing) {
  if (!lastRun || !lastRun.skipped) return failureNote(failing);
  const waiting = lastRun.channels - lastRun.ok;
  return '<p class="warn">YouTube asked us to slow down, so the last update stopped early. ' +
    `${waiting} of ${lastRun.channels} channels keep their saved videos and update in the next run, in about an hour.</p>`;
}

// A small warning when some channels did not update.
export function failureNote(failing) {
  if (!failing.length) return "";
  let names = [...failing].sort().slice(0, MAX_NAMED_FAILURES).join(", ");
  const more = failing.length - MAX_NAMED_FAILURES;
  if (more > 0) names += ` and ${more} more`;
  const count = `${failing.length} channel${failing.length > 1 ? "s" : ""}`;
  return `<p class="warn">${escapeHtml(count)} did not update in the last fetch: ${escapeHtml(names)}.</p>`;
}

function chips(shelves, withToday) {
  const items = withToday ? [`<a class="chip" href="#${TODAY}" data-view="${TODAY}">Today</a>`] : [];
  for (const shelf of shelves) {
    items.push(`<a class="chip" href="#${slug(shelf.topic)}" data-view="${slug(shelf.topic)}">` +
      `${escapeHtml(shortName(shelf.topic))}<span class="n">${shelf.items.length}</span></a>`);
  }
  return `<nav class="chips">${items.join("")}</nav>`;
}

function rail(shelves, withToday) {
  const items = withToday ? [`<a class="ri" href="#${TODAY}" data-view="${TODAY}"><span>Today</span></a>`] : [];
  for (const shelf of shelves) {
    items.push(`<a class="ri" href="#${slug(shelf.topic)}" data-view="${slug(shelf.topic)}">` +
      `<span>${escapeHtml(shelf.topic)}</span><span class="n">${shelf.items.length}</span></a>`);
  }
  return `<nav class="rail"><div class="rh">Topics</div>${items.join("")}</nav>`;
}

// Builds the sections, with what every entry needs: the time, settings, and logos.
class Page {
  constructor(now, settings, logos, target) {
    this.now = now;
    this.settings = settings;
    this.logos = logos;
    this.target = target;
  }

  today(today) {
    const topics = new Set(today.map((entry) => entry.topic)).size;
    const date = `${this.now.getDate()} ${MONTHS[this.now.getMonth()]}`;
    const head = `<h2>${WEEKDAYS[this.now.getDay()]}</h2><p>${date} · ${today.length} picks from ${topics} topics</p>`;
    return section(TODAY, head, today.map((entry) => this.entry(entry.item, entry.topic)).join(""));
  }

  topic(shelf) {
    const head = `<h2>${escapeHtml(shelf.topic)}</h2>` +
      `<p>${shelf.items.length} videos · fades over ${Number(shelf.halfLife)} days</p>`;
    const entries = shelf.items.map((item) => this.entry(item)).join("");
    const watched = shelf.watched.map((item) => this.entry(item)).join("");
    return section(slug(shelf.topic), head, entries, watched, shelf.watched.length);
  }

  entry(item, label = "") {
    const video = item.video;
    const title = this.settings.calm_titles ? calmTitle(video.title) : video.title;
    const heading = label ? `<span class="label">${escapeHtml(label)}</span>` : "";
    return `<div class="entry" data-id="${escapeHtml(video.id)}" data-channel="${escapeHtml(video.channel_id)}">` +
      `<a class="row" href="https://www.youtube.com/watch?v=${escapeHtml(video.id)}" target="${this.target}" rel="noopener">` +
      this.logo(video.channel_id, video.channel_title) +
      `<span class="text">${heading}<span class="t">${escapeHtml(title)}</span>` +
      `<span class="m">${escapeHtml(video.channel_title)} · ${when(video.published, this.now)}</span></span></a></div>`;
  }

  // The channel's logo, or its first letter when there is none.
  logo(channelId, channelTitle) {
    const letter = escapeHtml([...channelTitle.trim()].slice(0, 1).join("").toUpperCase());
    const url = this.logos[channelId];
    if (!url) return `<span class="logo">${letter}</span>`;
    return `<span class="logo" data-letter="${letter}"><img loading="lazy" src="${escapeHtml(url)}" alt=""></span>`;
  }
}

// A section: its heading, its list, then a closed "Watched" group (hidden while empty).
// The page script moves videos you open into that group.
function section(viewId, head, entries, watched = "", count = 0) {
  const empty = count ? "" : " empty";
  return `<section class="view" id="${viewId}"><div class="vh">${head}</div><div class="list">${entries}</div>` +
    `<details class="watched${empty}"><summary>Watched · <span class="wn">${count}</span></summary>${watched}</details>` +
    "</section>";
}

// "today" or "3d ago" for the last week, then a date such as "12 Nov". published: ms.
export function when(published, now) {
  const days = (now.getTime() - published) / DAY_MS;
  if (days < 1) return "today";
  if (days < 7) return `${Math.floor(days)}d ago`;
  const date = new Date(published);
  const text = `${date.getDate()} ${MONTHS[date.getMonth()].slice(0, 3)}`;
  return date.getFullYear() === now.getFullYear() ? text : `${text} ${date.getFullYear()}`;
}

// "Wed 09 Dec, 01:03", for the time of the last update.
export function stamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${WEEKDAYS[date.getDay()].slice(0, 3)} ${pad(date.getDate())} ${MONTHS[date.getMonth()].slice(0, 3)}, ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
