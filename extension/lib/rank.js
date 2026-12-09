// Give each video a score and fill one shelf per topic.
//
// score = freshness x cadence x standout x interest
//
// - freshness: halves after each half-life of the topic. News can fade in days,
//   essays in months.
// - cadence: channels that post often get less weight, and channels that post rarely
//   get more. Then a daily channel cannot fill a shelf.
// - standout: views compared to the median of the same channel. A channel's best
//   videos go up, and its weak videos go down.
// - interest: from your watch history, small and capped (see taste.js). x1.0 when
//   there is no history.
//
// Watched videos do not take a place on a shelf. The ones that would have made it are
// listed under "Watched" at the end.
//
// A video older than MAX_AGE_IN_HALF_LIVES half-lives is "older". Older videos only
// top up a shelf that has fewer than min_per_shelf fresh videos. Then a quiet topic
// shows good older videos instead of going empty.
//
// A video is { id, channel_id, channel_title, title, published, views, ... } with
// `published` in milliseconds.

import { UNSORTED, halfLives, shelfOrder, topicOf as topicMap } from "./config.js";
import { neutralTaste } from "./taste.js";

const DAY_MS = 86400000;
const MIN_UPLOADS_PER_WEEK = 0.1;
const STANDOUT_MIN_AGE_DAYS = 3;
const MAX_AGE_IN_HALF_LIVES = 6;
const CADENCE_RANGE = [0.3, 2.0];
const STANDOUT_RATIO_RANGE = [0.25, 4.0];

export function clamp(value, [low, high]) {
  return Math.min(high, Math.max(low, value));
}

export function ageDays(video, now) {
  return Math.max(0, (now - video.published) / DAY_MS);
}

export function freshness(age, halfLife) {
  return 0.5 ** (age / halfLife);
}

// published: a list of times in milliseconds.
export function uploadsPerWeek(published) {
  if (published.length < 2) return MIN_UPLOADS_PER_WEEK;
  const spanDays = (Math.max(...published) - Math.min(...published)) / DAY_MS;
  const weeks = Math.max(spanDays, 7) / 7;
  return Math.max(MIN_UPLOADS_PER_WEEK, (published.length - 1) / weeks);
}

// 1.0 for one video a week. Lower for busy channels, higher for rare ones.
export function cadenceFactor(rate) {
  return clamp(rate ** -0.5, CADENCE_RANGE);
}

// Compare views to the channel median. New videos stay neutral.
export function standoutFactor(views, medianViews, age) {
  if (age < STANDOUT_MIN_AGE_DAYS || medianViews <= 0) return 1;
  return clamp(views / medianViews, STANDOUT_RATIO_RANGE) ** 0.5;
}

export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function channelStats(videos, now) {
  const byChannel = groupBy(videos, (video) => video.channel_id);
  return new Map([...byChannel].map(([channel, group]) => [channel, stats(group, now)]));
}

function stats(videos, now) {
  const settled = videos.filter((video) => ageDays(video, now) >= STANDOUT_MIN_AGE_DAYS).map((video) => video.views);
  return { medianViews: median(settled), uploadsPerWeek: uploadsPerWeek(videos.map((video) => video.published)) };
}

export function scoreVideo(video, channel, halfLife, now, interest = 1) {
  const age = ageDays(video, now);
  const fresh = freshness(age, halfLife);
  const cadence = cadenceFactor(channel.uploadsPerWeek);
  const standout = standoutFactor(video.views, channel.medianViews, age);
  const older = age > halfLife * MAX_AGE_IN_HALF_LIVES;
  return { video, score: fresh * cadence * standout * interest, freshness: fresh, cadence, standout, age, older, interest };
}

// Take the best fresh videos. Top up with older videos if the shelf is thin.
export function pick(scored, perShelf, perChannel, minPerShelf = 0) {
  const fresh = scored.filter((item) => !item.older).sort((a, b) => b.score - a.score);
  const older = scored.filter((item) => item.older).sort((a, b) => worth(b) - worth(a));
  const taken = new Map();
  const chosen = takeSome(fresh, perShelf, perChannel, taken);
  return chosen.concat(takeSome(older, minPerShelf - chosen.length, perChannel, taken));
}

function worth(item) {
  return item.cadence * item.standout * item.interest;
}

function takeSome(items, limit, perChannel, taken) {
  const chosen = [];
  for (const item of items) {
    if (chosen.length >= limit) break;
    const count = taken.get(item.video.channel_id) || 0;
    if (count < perChannel) {
      taken.set(item.video.channel_id, count + 1);
      chosen.push(item);
    }
  }
  return chosen;
}

// One shelf per topic, in the topics' order, then Unsorted. Empty shelves are left out.
export function buildShelves(videos, config, now, taste = neutralTaste()) {
  const grouped = scoredByTopic(videos, config, now, taste);
  const lives = halfLives(config);
  const shelves = shelfOrder(config).map((name) => shelf(name, grouped.get(name) || [], lives.get(name), config, taste.watched));
  return shelves.filter((item) => item.items.length || item.watched.length);
}

function scoredByTopic(videos, config, now, taste) {
  const stats = channelStats(videos, now);
  const topics = topicMap(config);
  const lives = halfLives(config);
  const grouped = new Map();
  for (const video of videos) {
    const topic = topics.get(video.channel_id) || UNSORTED;
    const item = scoreVideo(video, stats.get(video.channel_id), lives.get(topic), now, taste.interestOf(video.channel_id));
    if (!grouped.has(topic)) grouped.set(topic, []);
    grouped.get(topic).push(item);
  }
  return grouped;
}

// Unwatched videos fill the shelf. Watched videos that would have made it go last.
function shelf(topic, scored, halfLife, config, watched) {
  const { per_shelf: perShelf, per_channel: perChannel, min_per_shelf: minPerShelf } = config.settings;
  const choose = (items) => pick(items, perShelf, perChannel, minPerShelf);
  const unwatched = scored.filter((item) => !watched.has(item.video.id));
  const seen = watched.size ? choose(scored).filter((item) => watched.has(item.video.id)) : [];
  return { topic, items: choose(unwatched), halfLife, watched: seen };
}

// One fresh, unwatched pick from each of `size` topics. Unsorted is left out.
//
// Scores from different topics do not compare fairly, so topics take turns. With
// history (`attention`), half the places go to the topics you watched least lately,
// and ties take turns. The other places rotate through the remaining topics: each
// day starts where the day before stopped. Inside a day, the strongest pick is first.
export function buildToday(shelves, size, day, attention = null) {
  const leads = leadsOf(shelves);
  const quiet = quietTopics(leads, Math.floor(size / 2), attention, day);
  const quietNames = new Set(quiet.map((entry) => entry.topic));
  const others = leads.filter((entry) => !quietNames.has(entry.topic));
  const places = size - quiet.length;
  const chosen = quiet.concat(rotate(others, day * places).slice(0, places));
  return chosen.sort((a, b) => strength(b) - strength(a));
}

// The best fresh video of each topic. Unsorted is left out.
function leadsOf(shelves) {
  const leads = [];
  for (const item of shelves) {
    const lead = item.topic === UNSORTED ? null : item.items.find((entry) => !entry.older);
    if (lead) leads.push({ topic: item.topic, item: lead });
  }
  return leads;
}

// The `count` topics you watched least lately. None without history.
function quietTopics(leads, count, attention, day) {
  if (!attention || !attention.size) return [];
  const turns = rotate(leads, day * count);
  return turns.sort((a, b) => (attention.get(a.topic) || 0) - (attention.get(b.topic) || 0)).slice(0, count);
}

function rotate(items, by) {
  if (!items.length) return [];
  const start = ((by % items.length) + items.length) % items.length;
  return items.slice(start).concat(items.slice(0, start));
}

function strength(entry) {
  return entry.item.freshness * entry.item.standout * entry.item.interest;
}

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const name = key(item);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  return groups;
}
