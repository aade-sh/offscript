// Topics and feed settings, and the topics as the feed uses them.
//
// A topic is { name, half_life_days, channels: [channel ids] }. Topics are the user's
// own: nothing about them is built in. A channel in no topic goes to Unsorted.

export const UNSORTED = "Unsorted";

export const DEFAULT_SETTINGS = Object.freeze({
  per_shelf: 12, // videos on each shelf
  min_per_shelf: 6, // top up thin shelves with good older videos
  per_channel: 2, // most videos from one channel on one shelf
  default_half_life_days: 14,
  include_shorts: false,
  today_size: 8, // picks in Today, at most one per topic
  calm_titles: true, // turn SHOUTING words into normal words
  layout: "shelves", // how the videos of a section are arranged
  thumbnails: "original", // which picture each video shows
});

// The values each choice setting may take, for the Settings page.
//   layout: "shelves" (a row that scrolls sideways), "grid", or "list" (one video per line).
//   thumbnails: "original" (the uploader's), "frame" (a still from the video), or "off".
export const SETTING_CHOICES = Object.freeze({
  layout: ["shelves", "grid", "list"],
  thumbnails: ["original", "frame", "off"],
});

// The range each number setting may take, for the Settings page.
export const SETTING_RANGES = Object.freeze({
  per_shelf: [3, 50],
  min_per_shelf: [0, 50],
  per_channel: [1, 12],
  default_half_life_days: [0.5, 365],
  today_size: [0, 20],
});

// New settings from the Settings page: { settings } with only valid values, or { error }.
export function checkSettings(raw) {
  const settings = {};
  for (const [name, value] of Object.entries(raw || {})) {
    const error = checkSetting(name, value);
    if (error) return { error };
    settings[name] = value;
  }
  return { settings };
}

function checkSetting(name, value) {
  if (!(name in DEFAULT_SETTINGS) || typeof value !== typeof DEFAULT_SETTINGS[name]) return `Unknown setting: ${name}.`;
  return outOfRange(name, value) || notAChoice(name, value);
}

function outOfRange(name, value) {
  const range = SETTING_RANGES[name];
  if (range && !(value >= range[0] && value <= range[1])) return `${name.replaceAll("_", " ")}: use ${range[0]} to ${range[1]}.`;
  return null;
}

function notAChoice(name, value) {
  const choices = SETTING_CHOICES[name];
  if (choices && !choices.includes(value)) return `${name}: use ${choices.join(", ")}.`;
  return null;
}

// Known settings with a valid value win over the defaults. Anything else is ignored.
export function settingsFrom(raw) {
  const settings = { ...DEFAULT_SETTINGS };
  for (const [name, value] of Object.entries(raw || {})) {
    if (!checkSetting(name, value)) settings[name] = value;
  }
  return settings;
}

export function makeConfig(settings, topics) {
  return { settings: settingsFrom(settings), topics: topics || [] };
}

// Each channel id to the name of its topic.
export function topicOf(config) {
  const map = new Map();
  for (const topic of config.topics) for (const channel of topic.channels) map.set(channel, topic.name);
  return map;
}

export function halfLives(config) {
  const lives = new Map(config.topics.map((topic) => [topic.name, topic.half_life_days]));
  if (!lives.has(UNSORTED)) lives.set(UNSORTED, config.settings.default_half_life_days);
  return lives;
}

export function shelfOrder(config) {
  const names = config.topics.map((topic) => topic.name);
  return names.includes(UNSORTED) ? names : [...names, UNSORTED];
}

export function channelIds(config) {
  return new Set(config.topics.flatMap((topic) => topic.channels));
}

// The topics as the feed uses them. With the subscription list (a Set): only channels
// you follow. Each keeps its topic. A followed channel in no topic goes to its placed
// topic (`placed`: channel -> topic name), or to Unsorted. Without the list (null), the
// topics are used as they are.
export function forFeed(config, subscribed, placed) {
  if (!subscribed) return config;
  const known = channelIds(config);
  const extra = new Map();
  for (const channel of [...subscribed].filter((id) => !known.has(id)).sort()) {
    const topic = placed[channel] || UNSORTED;
    if (!extra.has(topic)) extra.set(topic, []);
    extra.get(topic).push(channel);
  }
  const topics = config.topics.map((topic) => followed(topic, subscribed, take(extra, topic.name)));
  for (const [name, channels] of extra) {
    topics.push({ name, half_life_days: config.settings.default_half_life_days, channels });
  }
  return { ...config, topics };
}

function followed(topic, subscribed, extra) {
  return { ...topic, channels: [...topic.channels.filter((id) => subscribed.has(id)), ...extra] };
}

function take(map, key) {
  const value = map.get(key) || [];
  map.delete(key);
  return value;
}
