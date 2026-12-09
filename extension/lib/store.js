// What the extension keeps in browser storage, and the small, pure changes to it.
//
// Keys (all in storage.local):
//   topics        [{ name, half_life_days, channels }]      your shelves
//   settings      { per_shelf, ... }                       only what differs from the defaults
//   videos        { id: video }                            every video seen in a feed; published is ISO text
//   status        { channel: { ok, error, errorAt } }      the last fetch of each feed
//   categories    { channel: category or null }            YouTube's category, read once
//   placements    { channel: topic }                       topics chosen for new channels; kept
//   logos         { channel: url }                         round channel pictures
//   subscriptions { at, channels: [{ id, title, logo }] }  from your subscriptions page
//   watches       [{ video_id, channel_id, kind, progress, at, source }]
//   lastFetch     ISO text: when the feeds were last read
//   lastRun       { at, channels, ok, failed, skipped }: how the last read went
//
// The background script is the only writer. Pages read, and send it messages.

export const DATA_KEYS = [
  "topics", "settings", "videos", "status", "categories", "placements",
  "logos", "subscriptions", "watches", "lastFetch", "lastRun",
];
const EMPTY = {
  topics: [], settings: {}, videos: {}, status: {}, categories: {}, placements: {},
  logos: {}, subscriptions: null, watches: [], lastFetch: null, lastRun: null,
};

export const VIDEO_ID = /^[\w-]{11}$/;
export const CHANNEL_ID = /^UC[\w-]{22}$/;
// Channel logos live on YouTube's image servers. Anything else is dropped.
export const LOGO = /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\/[\w\-.=/~%]{1,400}$/;
export const WATCHED_PROGRESS = 0.8; // "mostly finished"
export const HISTORY_DAYS = 365;
const MAX_REMOVED_SHARE = 0.2; // a bigger drop is more likely a bug than real unsubscribes
const DAY_MS = 86400000;

export async function loadData(area) {
  const raw = await area.get(DATA_KEYS);
  return Object.fromEntries(DATA_KEYS.map((key) => [key, raw[key] ?? EMPTY[key]]));
}

// Changes run one at a time, each on fresh data, so two changes never undo each other.
let chain = Promise.resolve();

export function update(area, keys, change) {
  const run = chain.then(async () => {
    const current = await area.get(keys);
    const next = await change(Object.fromEntries(keys.map((key) => [key, current[key] ?? EMPTY[key]])));
    if (next) await area.set(next);
    return next;
  });
  chain = run.catch(() => {});
  return run;
}

// ---- Videos and feed status

// New videos are added. Known ones get their newer title, views, and description.
export function mergeVideos(videos, fetched) {
  const merged = { ...videos };
  for (const video of fetched) {
    const known = merged[video.id];
    merged[video.id] = known ? { ...known, ...pickFresh(video) } : video;
  }
  return merged;
}

function pickFresh({ channel_title, title, views, description }) {
  return { channel_title, title, views, description };
}

export function recordStatus(status, okIds, errors, at) {
  const next = { ...status };
  for (const channel of okIds) next[channel] = { ...next[channel], ok: at };
  for (const [channel, error] of Object.entries(errors)) next[channel] = { ...next[channel], error, errorAt: at };
  return next;
}

// Channels whose most recent fetch failed, with the error.
export function failingChannels(status) {
  const failing = {};
  for (const [channel, entry] of Object.entries(status)) {
    if (entry.errorAt && (!entry.ok || entry.errorAt > entry.ok)) failing[channel] = entry.error;
  }
  return failing;
}

// The newest video of each channel: [[channel, video id], ...].
export function latestVideoIds(videos) {
  const latest = new Map();
  for (const video of Object.values(videos)) {
    const known = latest.get(video.channel_id);
    if (!known || video.published > known.published) latest.set(video.channel_id, video);
  }
  return [...latest].map(([channel, video]) => [channel, video.id]);
}

// ---- Watch history

function eventKey(event) {
  return `${event.video_id} ${event.kind} ${event.source} ${event.at}`;
}

// Add watch events. One event per video, kind, source, and time; a repeat keeps the
// furthest progress. Events older than HISTORY_DAYS are dropped.
export function mergeWatches(watches, events, now) {
  const since = new Date(now - HISTORY_DAYS * DAY_MS).toISOString();
  const byKey = new Map(watches.map((event) => [eventKey(event), event]));
  for (const event of events) {
    const known = byKey.get(eventKey(event));
    byKey.set(eventKey(event), known ? combine(known, event) : event);
  }
  return [...byKey.values()].filter((event) => event.at >= since).sort((a, b) => (a.at < b.at ? -1 : 1));
}

function combine(known, event) {
  const progress = known.kind === "progress" ? Math.max(known.progress ?? 0, event.progress ?? 0) : null;
  return { ...known, progress, channel_id: known.channel_id || event.channel_id };
}

// Watched: opened from the feed, or mostly finished anywhere.
export function watchedIds(watches) {
  const watched = new Set();
  for (const event of watches) {
    if (event.kind === "opened" || event.progress >= WATCHED_PROGRESS) watched.add(event.video_id);
  }
  return watched;
}

// The history as the ranking uses it: watches with a channel, times in milliseconds.
export function historyFrom(watches) {
  const known = watches.filter((event) => event.channel_id);
  return {
    watches: known.map((event) => ({ video_id: event.video_id, channel_id: event.channel_id, at: Date.parse(event.at) })),
    watched: watchedIds(watches),
  };
}

// Watch events from the history page: [{ video_id, channel_id, progress, at }].
export function progressEvents(items) {
  return items.map((item) => ({
    video_id: item.video_id,
    channel_id: CHANNEL_ID.test(item.channel_id || "") ? item.channel_id : null,
    kind: "progress",
    progress: Math.min(Math.max(Number(item.progress) || 0, 0), 1),
    at: new Date(item.at).toISOString(),
    source: "extension",
  })).filter((event) => VIDEO_ID.test(event.video_id));
}

// ---- Subscriptions and logos

// The new subscription list, or an error. It refuses an empty list, and a list that
// removes more than 20% of channels at once.
export function replaceSubscriptions(current, channels, at) {
  if (!channels.length) return { error: "nothing found (signed out?)" };
  const before = new Set((current?.channels || []).map((channel) => channel.id));
  const incoming = new Set(channels.map((channel) => channel.id));
  const removed = [...before].filter((id) => !incoming.has(id));
  if (removed.length > before.size * MAX_REMOVED_SHARE) {
    return { error: `would remove ${removed.length} of ${before.size} channels, so the list was kept` };
  }
  const added = [...incoming].filter((id) => !before.has(id));
  return { subscriptions: { at, channels }, added, removed };
}

export function cleanChannels(channels) {
  return (channels || [])
    .filter((channel) => CHANNEL_ID.test(channel?.id || ""))
    .map((channel) => ({ id: channel.id, title: String(channel.title || "").slice(0, 200), logo: cleanLogo(channel.logo) }));
}

export function cleanLogo(value) {
  return typeof value === "string" && LOGO.test(value) ? value : "";
}

// Logos on record, with the newest from the subscription list. Old ones are kept.
export function mergeLogos(logos, channels) {
  const merged = { ...logos };
  for (const channel of channels) if (channel.logo) merged[channel.id] = channel.logo;
  return merged;
}

// Channel names: from the subscription list, else from the channel's videos.
export function channelTitles(data) {
  const titles = {};
  for (const video of Object.values(data.videos)) titles[video.channel_id] = video.channel_title;
  for (const channel of data.subscriptions?.channels || []) if (channel.title) titles[channel.id] = channel.title;
  return titles;
}
