// Build the feed from stored data: the topics as the feed uses them, the shelves,
// Today, and what the page needs to show them. Pure: no storage and no network.

import { channelIds, forFeed, makeConfig, topicOf } from "./config.js";
import { buildShelves, buildToday } from "./rank.js";
import { channelTitles, failingChannels, historyFrom } from "./store.js";
import { tasteFrom } from "./taste.js";

const ORDINAL_OF_1970 = 719163; // Python's date(1970, 1, 1).toordinal()

// The local date as a day number. Today's topics rotate by it.
export function dayNumber(now) {
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) + ORDINAL_OF_1970;
}

// The followed channels, or null when the subscription list is not known yet.
export function subscribedSet(subscriptions) {
  const ids = (subscriptions?.channels || []).map((channel) => channel.id);
  return ids.length ? new Set(ids) : null;
}

export function feedConfig(data) {
  return forFeed(makeConfig(data.settings, data.topics), subscribedSet(data.subscriptions), data.placements);
}

export function buildFeed(data, now) {
  const config = feedConfig(data);
  const wanted = channelIds(config);
  const videos = Object.values(data.videos)
    .filter((video) => wanted.has(video.channel_id))
    .map((video) => ({ ...video, published: Date.parse(video.published) }));
  const taste = tasteFrom(historyFrom(data.watches), topicOf(config), now.getTime());
  const shelves = buildShelves(videos, config, now.getTime(), taste);
  const today = buildToday(shelves, config.settings.today_size, dayNumber(now), taste.attention);
  return {
    shelves,
    today,
    settings: config.settings,
    failing: failingNames(data, wanted),
    logos: data.logos,
    watched: taste.watched,
    lastFetch: data.lastFetch,
    lastRun: data.lastRun,
    channels: wanted.size,
  };
}

// Names of followed channels whose last fetch failed.
function failingNames(data, wanted) {
  const titles = channelTitles(data);
  return Object.keys(failingChannels(data.status))
    .filter((channel) => wanted.has(channel))
    .map((channel) => titles[channel] || channel);
}
