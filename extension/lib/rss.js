// Get and read the public RSS feed of each YouTube channel.
//
// The feed is read with regular expressions, not an XML parser, so the same code runs in
// a Chrome service worker (which has no DOMParser) and in Node for the tests.

import { getText } from "./net.js";

const FEED_URL = "https://www.youtube.com/feeds/videos.xml?";
const WORKERS = 6;
// "Too many requests" and "service unavailable": YouTube asks us to slow down.
const SLOW_DOWN = new Set([429, 503]);
const MAX_SLOW_DOWN = 3; // after this many, the run stops and the rest wait for the next one

// The "UULF" playlist holds only the long videos of a channel, so it leaves out Shorts.
export function feedQuery(channelId, includeShorts) {
  return includeShorts ? `channel_id=${channelId}` : `playlist_id=UULF${channelId.slice(2)}`;
}

export function isShort(video) {
  return video.url.includes("/shorts/");
}

export async function fetchChannel(channelId, includeShorts, get = getText) {
  const first = await get(FEED_URL + feedQuery(channelId, includeShorts));
  if (first.status !== 404 || includeShorts) return parseFeed(feedText(first));
  // Some channels have no long-video playlist. Use the full feed and remove Shorts.
  const all = await get(FEED_URL + feedQuery(channelId, true));
  return parseFeed(feedText(all)).filter((video) => !isShort(video));
}

function feedText(reply) {
  if (reply.status === 200) return reply.text;
  throw Object.assign(new Error(`HTTP ${reply.status}`), { status: reply.status });
}

// Many channels at once, a few at a time. One failed channel does not stop the others,
// but when YouTube asks us to slow down a few times, the run stops: the channels not
// read yet are `skipped`, and wait for the next run. `ok`: the channels that answered.
export async function fetchAll(channelIds, includeShorts, fetchOne = fetchChannel) {
  const run = { videos: [], ok: [], errors: {}, queue: [...channelIds], slowDowns: 0 };
  const worker = async () => {
    for (let id = run.queue.shift(); id !== undefined; id = run.queue.shift()) await fetchInto(run, id, includeShorts, fetchOne);
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  const skipped = channelIds.length - run.ok.length - Object.keys(run.errors).length;
  return { videos: run.videos.flat(), ok: run.ok, errors: run.errors, skipped };
}

async function fetchInto(run, id, includeShorts, fetchOne) {
  try {
    run.videos.push(await fetchOne(id, includeShorts));
    run.ok.push(id);
  } catch (error) {
    run.errors[id] = String(error.message || error);
    if (SLOW_DOWN.has(error.status) && ++run.slowDowns >= MAX_SLOW_DOWN) run.queue.length = 0;
  }
}

// ---- Reading the feed

const ENTRY = /<entry[\s>][\s\S]*?<\/entry>/g;

export function parseFeed(xml) {
  if (!/<feed[\s>]/.test(xml)) throw new Error("not a feed");
  return (xml.match(ENTRY) || []).map(entryVideo);
}

function entryVideo(entry) {
  const group = element(entry, "media:group");
  const link = (entry.match(/<link\b[^>]*\brel="alternate"[^>]*>/) || [""])[0];
  return {
    id: element(entry, "yt:videoId"),
    channel_id: element(entry, "yt:channelId"),
    channel_title: element(element(entry, "author", false), "name"),
    title: element(entry, "title"),
    published: new Date(element(entry, "published")).toISOString(),
    views: Number(attribute(group, "media:statistics", "views")) || 0,
    description: element(group, "media:description"),
    url: attribute(link, "link", "href"),
  };
}

// The text inside the first <tag>...</tag>, decoded and trimmed (raw when decode is false).
function element(xml, tag, decode = true) {
  const found = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  if (!found) return "";
  return decode ? decodeText(found[1]).trim() : found[1];
}

function attribute(xml, tag, name) {
  const found = xml.match(new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`));
  return found ? decodeText(found[1]) : "";
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeText(text) {
  const plain = text.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1");
  return plain.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => entity(whole, code));
}

function entity(whole, code) {
  if (code[0] !== "#") return NAMED[code] ?? whole;
  const number = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return number <= 0x10ffff ? String.fromCodePoint(number) : whole;
}
