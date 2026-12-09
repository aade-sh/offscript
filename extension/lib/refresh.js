// Read every followed channel's feed, keep the videos, read a few missing categories, and
// place new channels. The background script runs this about once an hour.

import { readCategories } from "./category.js";
import { UNSORTED, channelIds, makeConfig, topicOf } from "./config.js";
import { channelWords, confident, guesses, vectors } from "./place.js";
import { fetchAll, fetchChannel } from "./rss.js";
import { latestVideoIds, loadData, mergeVideos, recordStatus, update } from "./store.js";
import { subscribedSet } from "./build.js";

const PLACE_KEYS = ["topics", "settings", "subscriptions", "placements", "videos", "categories"];

// deps: fetchOne(channel, includeShorts), readMany([[channel, video]]), now().
export async function refresh(area, deps = {}) {
  const { fetchOne = fetchChannel, readMany = readCategories, now = () => new Date() } = deps;
  await area.set({ lastAttempt: now().toISOString() });
  const data = await loadData(area);
  const config = makeConfig(data.settings, data.topics);
  const ids = [...(subscribedSet(data.subscriptions) || channelIds(config))].sort();
  const { videos, ok, errors, skipped } = await fetchAll(ids, config.settings.include_shorts, fetchOne);
  const run = { at: now().toISOString(), channels: ids.length, ok: ok.length, failed: Object.keys(errors).length, skipped };
  await saveFetch(area, videos, errors, run, ok);
  // A run that YouTube slowed down reads no watch pages either.
  const categories = skipped ? 0 : await updateCategories(area, ids, channelIds(config), readMany);
  const placed = await placeNewChannels(area);
  const failed = Object.keys(errors).length;
  return { channels: ids.length, videos: videos.length, failed, skipped, categories, placed };
}

// lastFetch moves only when some feed answered, so an offline run is tried again soon.
function saveFetch(area, videos, errors, run, ok) {
  return update(area, ["videos", "status"], (current) => ({
    videos: mergeVideos(current.videos, videos),
    status: recordStatus(current.status, ok, errors, run.at),
    lastRun: run,
    ...(ok.length ? { lastFetch: run.at } : {}),
  }));
}

// Read YouTube's category for a few followed channels that have none on record yet,
// channels outside your topics first. Returns how many were read.
async function updateCategories(area, ids, inTopics, readMany) {
  const data = await loadData(area);
  const followed = new Set(ids);
  const missing = latestVideoIds(data.videos)
    .filter(([channel]) => followed.has(channel) && !(channel in data.categories))
    .sort(([a], [b]) => Number(inTopics.has(a)) - Number(inTopics.has(b)));
  if (!missing.length) return 0;
  const found = await readMany(missing);
  const count = Object.keys(found).length;
  if (count) await update(area, ["categories"], (current) => ({ categories: { ...current.categories, ...found } }));
  return count;
}

async function placeNewChannels(area) {
  let placed = 0;
  await update(area, PLACE_KEYS, (data) => {
    const placements = placeNew(data);
    placed = Object.keys(placements).length - Object.keys(data.placements).length;
    return placed ? { placements } : null;
  });
  return placed;
}

// Followed channels in no topic get a topic when the match is clear. A placement is
// kept, so a channel does not move between shelves from run to run.
export function placeNew(data) {
  const config = makeConfig(data.settings, data.topics);
  const inTopics = channelIds(config);
  const subscribed = [...(subscribedSet(data.subscriptions) || [])];
  const fresh = subscribed.filter((id) => !inTopics.has(id) && !(id in data.placements)).sort();
  if (!fresh.length) return data.placements;
  const known = knownTopics(config, data.placements);
  const vecs = vectors(channelWords(Object.values(data.videos)));
  const placements = { ...data.placements };
  for (const channel of fresh) {
    const guess = confident(guesses(channel, vecs, data.categories, known));
    if (guess) placements[channel] = guess.topic;
  }
  return placements;
}

// Channels already on a real topic: placed ones, then your topics (which win).
export function knownTopics(config, placements) {
  const known = new Map(Object.entries(placements));
  for (const [channel, topic] of topicOf(config)) known.set(channel, topic);
  for (const [channel, topic] of known) if (topic === UNSORTED) known.delete(channel);
  return known;
}
