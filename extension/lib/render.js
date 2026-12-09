// Write the feed as one long page: Today first, then one section per topic.
//
// Wide screens get a topic rail on the left, phones a row of chips at the top; both follow
// your scroll and jump on click. Two settings set the look:
//
//   layout      shelves: each section is a row of cards that scrolls sideways
//               grid:    each section is a grid of cards
//               list:    one video per line
//   thumbnails  original or frame (a still from the video): a picture for each video
//               off: no pictures. Cards show the channel and the title; lines, the logo.
//
// In the list, watched videos wait in a closed "Watched" group at the end of their
// section. With cards, they go to the end of the section, greyed, with a red bar.
//
// Returns HTML text. Every value from YouTube goes through escapeHtml.

import { GEAR, TAG } from "./icons.js";
import { calmTitle } from "./tidy.js";

const MAX_NAMED_FAILURES = 5;
const TODAY = "today";
const DAY_MS = 86400000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
  "October", "November", "December"];

// The picture of each video, by the "thumbnails" setting. hqdefault and hq2 are 480 × 360
// with the 16:9 picture in the middle, so the page crops them to 16:9.
const PICTURES = { original: "hqdefault", frame: "hq2" };
const LAYOUTS = new Set(["shelves", "grid", "list"]);
const VIEW_UNITS = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
const ARROWS = '<button class="arrow back" type="button" tabindex="-1" aria-label="Scroll back">\u2039</button>' +
  '<button class="arrow next" type="button" tabindex="-1" aria-label="Scroll on">\u203A</button>';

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
    `<a class="icon" href="topics.html" title="Topics" aria-label="Topics">${TAG}</a>` +
    `<a class="icon" href="options.html" title="Settings" aria-label="Settings">${GEAR}</a></span></div>`;
  return `<div class="${page.look()}">${bar}<div class="layout">${rail(shelves, feed.today.length > 0)}` +
    `<main class="main">${main}</main></div></div>`;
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
    this.layout = LAYOUTS.has(settings.layout) ? settings.layout : "list";
    this.cards = this.layout !== "list";
    this.picture = PICTURES[settings.thumbnails] || null;
  }

  // The classes of the whole page, such as "feed is-shelves cards thumbs".
  look() {
    return `feed is-${this.layout} ${this.kind()}`;
  }

  kind() {
    return `${this.cards ? "cards" : "lines"}${this.picture ? " thumbs" : ""}`;
  }

  today(today) {
    const topics = new Set(today.map((entry) => entry.topic)).size;
    const date = `${this.now.getDate()} ${MONTHS[this.now.getMonth()]}`;
    const head = `<h2>${WEEKDAYS[this.now.getDay()]}</h2><p>${date} · ${today.length} picks from ${topics} topics</p>`;
    return this.section(TODAY, head, today.map((entry) => this.entry(entry.item, entry.topic)).join(""));
  }

  topic(shelf) {
    const head = `<h2>${escapeHtml(shelf.topic)}</h2>` +
      `<p>${shelf.items.length} videos · fades over ${Number(shelf.halfLife)} days</p>`;
    const entries = shelf.items.map((item) => this.entry(item)).join("");
    const watched = shelf.watched.map((item) => this.entry(item, "", true)).join("");
    return this.section(slug(shelf.topic), head, entries, watched, shelf.watched.length);
  }

  // A section: its heading, then its videos. In the list, watched videos wait in a closed
  // "Watched" group (hidden while empty); with cards, they end the row. The page script
  // moves videos you open there.
  section(viewId, head, entries, watched = "", count = 0) {
    const top = `<section class="view" id="${viewId}"><div class="vh">${head}</div>`;
    if (this.cards) return `${top}${this.cardList(entries + watched)}</section>`;
    const empty = count ? "" : " empty";
    return `${top}<div class="list">${entries}</div>` +
      `<details class="watched${empty}"><summary>Watched · <span class="wn">${count}</span></summary>${watched}</details>` +
      "</section>";
  }

  // Shelves scroll sideways, with an arrow at each end for the mouse.
  cardList(entries) {
    const list = `<div class="list">${entries}</div>`;
    return this.layout === "shelves" ? `<div class="track">${list}${ARROWS}</div>` : list;
  }

  entry(item, label = "", seen = false) {
    const video = item.video;
    return `<div class="entry${seen ? " seen" : ""}" data-id="${escapeHtml(video.id)}" data-channel="${escapeHtml(video.channel_id)}">` +
      `<a class="row" href="https://www.youtube.com/watch?v=${escapeHtml(video.id)}" target="${this.target}" rel="noopener">` +
      ENTRIES[this.kind()](this.parts(video, label)) + "</a></div>";
  }

  // The pieces an entry is made of. Each kind of entry uses some of them.
  parts(video, label) {
    const title = this.settings.calm_titles ? calmTitle(video.title) : video.title;
    const heading = label ? `<span class="label">${escapeHtml(label)}</span>` : "";
    return {
      logo: this.logo(video.channel_id, video.channel_title),
      picture: this.picture ? thumbnail(video.id, this.picture) : "",
      title: `${heading}<span class="t">${escapeHtml(title)}</span>`,
      channel: escapeHtml(video.channel_title),
      when: when(video.published, this.now),
      stats: [viewCount(video.views), when(video.published, this.now)].filter(Boolean).join(" · "),
    };
  }

  // The channel's logo, or its first letter when there is none.
  logo(channelId, channelTitle) {
    const letter = escapeHtml([...channelTitle.trim()].slice(0, 1).join("").toUpperCase());
    const url = this.logos[channelId];
    if (!url) return `<span class="logo">${letter}</span>`;
    return `<span class="logo" data-letter="${letter}"><img loading="lazy" src="${escapeHtml(url)}" alt=""></span>`;
  }
}

// The inside of each kind of entry (Page.kind).
const ENTRIES = {
  // A line: logo, title, channel and time.
  "lines": (p) => `${p.logo}<span class="text">${p.title}<span class="m">${p.channel} · ${p.when}</span></span>`,
  // A line with a small picture in place of the logo.
  "lines thumbs": (p) => `${p.picture}<span class="text">${p.title}<span class="m">${p.channel}</span>` +
    `<span class="m">${p.stats}</span></span>`,
  // A card without a picture: the channel at the top, then the title.
  "cards": (p) => `<span class="who">${p.logo}<span class="cn">${p.channel}</span></span>` +
    `<span class="text">${p.title}<span class="m">${p.stats}</span></span>`,
  // A card like YouTube's: the picture, then the logo beside the title.
  "cards thumbs": (p) => `${p.picture}<span class="info">${p.logo}<span class="text">${p.title}` +
    `<span class="m">${p.channel}</span><span class="m">${p.stats}</span></span></span>`,
};

function thumbnail(videoId, picture) {
  return `<span class="thumb"><img loading="lazy" src="https://i.ytimg.com/vi/${escapeHtml(videoId)}/${picture}.jpg" alt=""></span>`;
}

// "1.2M views", like YouTube. Nothing when the count is not known.
export function viewCount(views) {
  if (!(views > 0)) return "";
  const [size, unit] = VIEW_UNITS.find(([limit]) => views >= limit) || [1, ""];
  const value = views / size;
  const text = value < 10 && size > 1 ? Math.floor(value * 10) / 10 : Math.floor(value);
  return `${text}${unit} ${views === 1 ? "view" : "views"}`;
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
