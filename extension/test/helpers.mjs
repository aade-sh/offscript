// Shared test data: videos, times, and a fake storage area.
export const DAY_MS = 86400000;
export const NOW = Date.UTC(2026, 11, 8);

export function video(id, channel, daysOld, views = 1000, extra = {}) {
  return {
    id, channel_id: channel, channel_title: channel, title: id, published: NOW - daysOld * DAY_MS, views,
    description: "", url: `https://www.youtube.com/watch?v=${id}`, ...extra,
  };
}

export function config(topics, settings = {}) {
  return {
    settings: { per_shelf: 12, min_per_shelf: 6, per_channel: 2, default_half_life_days: 14, include_shorts: false,
      today_size: 8, calm_titles: true, ...settings },
    topics: topics.map(([name, half_life_days, channels]) => ({ name, half_life_days, channels })),
  };
}

// Like browser.storage.local: get(keys) and set(values), with copies in and out.
export function fakeArea(stored = {}) {
  const store = structuredClone(stored);
  return {
    store,
    async get(keys) {
      const names = keys === null || keys === undefined ? Object.keys(store) : [].concat(keys);
      return structuredClone(Object.fromEntries(names.filter((k) => k in store).map((k) => [k, store[k]])));
    },
    async set(values) { Object.assign(store, structuredClone(values)); },
    async remove(keys) { for (const key of [].concat(keys)) delete store[key]; },
  };
}

// Channel ids and video ids in the real shapes.
export const ch = (letter) => `UC${letter.repeat(22)}`;
export const vid = (letter, n = 0) => `${letter.repeat(10)}${n}`;
