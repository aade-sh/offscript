// Data files: a backup of everything the extension keeps, as JSON.
//
//   { "format": "offscript", "version": 1, "exported_at", "settings", "topics",
//     "placements", "categories", "logos", "videos": [...], "subscriptions", "watches": [...] }
//
// `python -m ytfeed export` writes the same format, for the move from the old setup.
// On import, every part is optional except format and version. Bad entries are dropped.

import { settingsFrom } from "./config.js";
import { CHANNEL_ID, VIDEO_ID, cleanChannels, cleanLogo, mergeWatches } from "./store.js";

export const FORMAT = "offscript";
// Files from before the name changed (Better YouTube) have the same layout.
const OLD_FORMATS = new Set(["better-youtube"]);
export const VERSION = 1;
const KINDS = new Set(["opened", "progress"]);
const SOURCES = new Set(["page", "extension", "takeout"]);

// The file for the stored data (from loadData).
export function exportFile(data, now = new Date()) {
  return {
    format: FORMAT,
    version: VERSION,
    exported_at: now.toISOString(),
    settings: data.settings,
    topics: data.topics,
    placements: data.placements,
    categories: data.categories,
    logos: data.logos,
    videos: Object.values(data.videos),
    subscriptions: data.subscriptions,
    watches: data.watches,
  };
}

// "offscript-2026-12-09.json"
export function exportName(now = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `offscript-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

// { data, summary } or { error }.
export function cleanImport(raw, now = Date.now()) {
  if (!isDataFile(raw)) {
    return { error: `This is not an Offscript data file (format "${FORMAT}", version ${VERSION}).` };
  }
  const data = {
    topics: cleanTopics(raw.topics),
    settings: cleanSettings(raw.settings),
    videos: cleanVideos(raw.videos),
    status: {},
    categories: cleanMap(raw.categories, (value) => (typeof value === "string" ? value : null)),
    placements: cleanMap(raw.placements, (value) => (typeof value === "string" ? value : undefined)),
    logos: cleanMap(raw.logos, (value) => cleanLogo(value) || undefined),
    subscriptions: cleanSubscriptions(raw.subscriptions),
    watches: mergeWatches([], cleanWatches(raw.watches), now),
    lastFetch: null,
    lastRun: null,
  };
  return { data, summary: summary(data) };
}

function isDataFile(raw) {
  return Boolean(raw) && (raw.format === FORMAT || OLD_FORMATS.has(raw.format)) && raw.version === VERSION;
}

export function summary(data) {
  return {
    topics: data.topics.length,
    channels: new Set([...data.topics.flatMap((topic) => topic.channels),
      ...(data.subscriptions?.channels || []).map((channel) => channel.id)]).size,
    videos: Object.keys(data.videos).length,
    watches: data.watches.length,
  };
}

// Only the settings the file gives, so later changes to the defaults still apply.
function cleanSettings(settings) {
  const valid = settingsFrom(settings);
  return Object.fromEntries(Object.entries(settings || {}).filter(([name, value]) => valid[name] === value));
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function cleanTopics(topics) {
  return list(topics)
    .filter((topic) => typeof topic?.name === "string" && topic.name.trim())
    .map((topic) => ({
      name: topic.name.trim().slice(0, 100),
      half_life_days: Number(topic.half_life_days) > 0 ? Number(topic.half_life_days) : 14,
      channels: list(topic.channels).filter((id) => CHANNEL_ID.test(id)),
    }));
}

function cleanVideos(videos) {
  const clean = {};
  for (const video of list(videos).filter(validVideo)) clean[video.id] = cleanVideo(video);
  return clean;
}

function validVideo(video) {
  return VIDEO_ID.test(video?.id || "") && CHANNEL_ID.test(video.channel_id || "") && validTime(video.published);
}

function validTime(value) {
  return !Number.isNaN(new Date(value).getTime());
}

function text(value) {
  return String(value ?? "");
}

function cleanVideo(video) {
  return {
    id: video.id,
    channel_id: video.channel_id,
    channel_title: text(video.channel_title),
    title: text(video.title),
    published: new Date(video.published).toISOString(),
    views: Number(video.views) || 0,
    description: text(video.description),
    url: text(video.url) || `https://www.youtube.com/watch?v=${video.id}`,
  };
}

// Keys must be channel ids; values that clean to undefined are dropped.
function cleanMap(map, clean) {
  const result = {};
  for (const [channel, value] of Object.entries(map && typeof map === "object" ? map : {})) {
    const cleaned = clean(value);
    if (CHANNEL_ID.test(channel) && cleaned !== undefined) result[channel] = cleaned;
  }
  return result;
}

function cleanSubscriptions(subscriptions) {
  const channels = cleanChannels(subscriptions?.channels);
  if (!channels.length) return null;
  const at = new Date(subscriptions.at);
  return { at: Number.isNaN(at.getTime()) ? new Date().toISOString() : at.toISOString(), channels };
}

function cleanWatches(watches) {
  return list(watches).map(cleanWatch).filter(Boolean);
}

function validWatch(event) {
  return VIDEO_ID.test(event?.video_id || "") && KINDS.has(event.kind) && SOURCES.has(event.source) && validTime(event.at);
}

function cleanWatch(event) {
  if (!validWatch(event)) return null;
  return {
    video_id: event.video_id,
    channel_id: CHANNEL_ID.test(event.channel_id || "") ? event.channel_id : null,
    kind: event.kind,
    progress: event.kind === "progress" ? share(event.progress) : null,
    at: new Date(event.at).toISOString(),
    source: event.source,
  };
}

function share(value) {
  return Math.min(Math.max(Number(value) || 0, 0), 1);
}
