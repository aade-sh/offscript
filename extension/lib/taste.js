// Turn your watch history into small, capped changes to the ranking.
//
// History may only widen or balance the feed. It must never narrow it.
//
// - interest: channels you watch move up, up to x1.5. A watch counts half after 60
//   days. Once the history covers 90 days, channels you follow but never watch move
//   down a little (x0.85). Before that, too little is known, so they stay at x1.0.
// - attention: how much you watched each topic lately (the last 30 days, a watch counts
//   half after 7 days). Today gives half its places to the topics with the least.
// - watched: mostly finished, or opened from the feed. Never picked for Today. Listed
//   under "Watched" at the end of its shelf.
//
// Each video counts once, at its latest watch. A watch is { video_id, channel_id, at }
// with `at` in milliseconds.

const DAY_MS = 86400000;
const INTEREST_HALF_LIFE_DAYS = 60;
const FULL_INTEREST = 3; // this many recent videos from a channel give the full boost
const MAX_BOOST = 0.5;
const IGNORED_FACTOR = 0.85;
const MIN_HISTORY_DAYS = 90;
const ATTENTION_HALF_LIFE_DAYS = 7;
const ATTENTION_DAYS = 30;

export function neutralTaste() {
  return makeTaste(new Map(), new Map(), new Set(), 1);
}

function makeTaste(interest, attention, watched, defaultInterest) {
  return {
    interest,
    attention,
    watched,
    defaultInterest,
    interestOf: (channel) => interest.get(channel) ?? defaultInterest,
  };
}

// history: { watches, watched } or null. No history gives a neutral taste.
export function tasteFrom(history, topicOf, now) {
  if (!history) return neutralTaste();
  const watches = latestWatches(history.watches);
  const knownFor = Math.max(0, ...watches.map((watch) => daysSince(watch.at, now)));
  return makeTaste(
    channelInterest(watches, now),
    topicAttention(watches, topicOf, now),
    history.watched,
    knownFor >= MIN_HISTORY_DAYS ? IGNORED_FACTOR : 1,
  );
}

// One watch for each video: the latest.
export function latestWatches(watches) {
  const latest = new Map();
  for (const watch of watches) {
    const known = latest.get(watch.video_id);
    if (!known || watch.at > known.at) latest.set(watch.video_id, watch);
  }
  return [...latest.values()];
}

export function channelInterest(watches, now) {
  const amounts = new Map();
  for (const watch of watches) add(amounts, watch.channel_id, decay(watch.at, now, INTEREST_HALF_LIFE_DAYS));
  return new Map([...amounts].map(([channel, amount]) => [channel, interestFactor(amount)]));
}

// x1.0 for no recent watches, rising to x1.5 at FULL_INTEREST videos.
export function interestFactor(amount) {
  return 1 + (MAX_BOOST * Math.min(amount, FULL_INTEREST)) / FULL_INTEREST;
}

// Recent watching per topic. Channels you do not follow belong to no topic.
export function topicAttention(watches, topicOf, now) {
  const amounts = new Map();
  for (const watch of watches) {
    const topic = topicOf.get(watch.channel_id);
    if (topic && daysSince(watch.at, now) <= ATTENTION_DAYS) {
      add(amounts, topic, decay(watch.at, now, ATTENTION_HALF_LIFE_DAYS));
    }
  }
  return amounts;
}

function add(map, key, amount) {
  map.set(key, (map.get(key) || 0) + amount);
}

export function daysSince(at, now) {
  return Math.max(0, (now - at) / DAY_MS);
}

export function decay(at, now, halfLife) {
  return 0.5 ** (daysSince(at, now) / halfLife);
}
