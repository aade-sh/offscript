import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildFeed, dayNumber } from "../lib/build.js";
import {
  failingChannels, historyFrom, latestVideoIds, mergeLogos, mergeVideos, mergeWatches, progressEvents, recordStatus,
  replaceSubscriptions, update, watchedIds,
} from "../lib/store.js";
import { DAY_MS, NOW, ch, fakeArea, vid } from "./helpers.mjs";

const iso = (ms) => new Date(ms).toISOString();

describe("videos and feed status", () => {
  test("a known video gets its new title and views, and keeps its date", () => {
    const old = { id: "a", channel_id: "A", channel_title: "A", title: "Old", published: "2026-01-01T00:00:00.000Z", views: 1, description: "", url: "u" };
    const merged = mergeVideos({ a: old }, [{ ...old, title: "New", views: 9, published: "2027-01-01T00:00:00.000Z" }]);
    assert.equal(merged.a.title, "New");
    assert.equal(merged.a.views, 9);
    assert.equal(merged.a.published, old.published);
  });
  test("a failure is reported until a later success", () => {
    let status = recordStatus({}, ["A"], { B: "cut off" }, "2026-12-08T01:00:00Z");
    assert.deepEqual(failingChannels(status), { B: "cut off" });
    status = recordStatus(status, ["A", "B"], {}, "2026-12-08T02:00:00Z");
    assert.deepEqual(failingChannels(status), {});
    status = recordStatus(status, [], { A: "404" }, "2026-12-08T03:00:00Z");
    assert.deepEqual(failingChannels(status), { A: "404" });
  });
  test("the newest video of each channel", () => {
    const videos = { a: { id: "a", channel_id: "A", published: "2026-01-01" }, b: { id: "b", channel_id: "A", published: "2026-02-01" } };
    assert.deepEqual(latestVideoIds(videos), [["A", "b"]]);
  });
});

describe("watch history", () => {
  const event = (video, kind, progress, daysAgo, source = "extension") =>
    ({ video_id: video, channel_id: ch("a"), kind, progress, at: iso(NOW - daysAgo * DAY_MS), source });
  test("a repeat keeps the furthest progress; old events are dropped", () => {
    const merged = mergeWatches([event(vid("a"), "progress", 0.3, 1)],
      [event(vid("a"), "progress", 0.9, 1), event(vid("a"), "progress", 0.1, 1), event(vid("b"), "progress", 1, 400)], NOW);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].progress, 0.9);
  });
  test("watched: opened from the feed, or mostly finished", () => {
    const events = [event(vid("a"), "opened", null, 1, "page"), event(vid("b"), "progress", 0.8, 1), event(vid("c"), "progress", 0.5, 1)];
    assert.deepEqual(watchedIds(events), new Set([vid("a"), vid("b")]));
    assert.equal(historyFrom(events).watches[0].at, NOW - DAY_MS);
  });
  test("history page items become progress events; bad ids are dropped", () => {
    const events = progressEvents([
      { video_id: vid("a"), channel_id: ch("a"), progress: 1.7, at: "2026-12-08T00:00:00.000Z" },
      { video_id: "short", channel_id: "nope", progress: 0.5, at: "2026-12-08T00:00:00.000Z" },
    ]);
    assert.deepEqual(events, [{ video_id: vid("a"), channel_id: ch("a"), kind: "progress", progress: 1,
      at: "2026-12-08T00:00:00.000Z", source: "extension" }]);
  });
});

describe("subscriptions", () => {
  const list = (n) => Array.from({ length: n }, (_, i) => ({ id: `UC${String(i).padStart(22, "0")}`, title: `C${i}`, logo: "" }));
  test("never empty, and never more than a 20% drop at once", () => {
    assert.ok(replaceSubscriptions(null, [], "t").error);
    const current = { channels: list(10) };
    assert.ok(replaceSubscriptions(current, list(7), "t").error);
    const change = replaceSubscriptions(current, [...list(8), ...list(12).slice(10)], "t");
    assert.deepEqual([change.added.length, change.removed.length], [2, 2]);
  });
  test("logos: new ones replace, old ones stay", () => {
    assert.deepEqual(mergeLogos({ A: "old", B: "b" }, [{ id: "A", logo: "new" }, { id: "B", logo: "" }]), { A: "new", B: "b" });
  });
});

describe("storage updates", () => {
  test("run one at a time, each on fresh data", async () => {
    const area = fakeArea({ watches: [] });
    const add = (n) => update(area, ["watches"], async (current) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { watches: [...current.watches, n] };
    });
    await Promise.all([add(1), add(2), add(3)]);
    assert.deepEqual(area.store.watches, [1, 2, 3]);
  });
});

describe("the whole feed", () => {
  const video = (id, channel, daysAgo) => ({ id, channel_id: channel, channel_title: channel, title: id,
    published: iso(NOW - daysAgo * DAY_MS), views: 100, description: "", url: "" });
  const data = {
    topics: [{ name: "Football", half_life_days: 3, channels: [ch("a"), ch("x")] }],
    settings: {}, placements: { [ch("n")]: "Football" }, categories: {}, logos: {}, lastFetch: null,
    status: { [ch("a")]: { error: "404", errorAt: "2026-12-08T00:00:00Z" } },
    videos: Object.fromEntries([video(vid("a"), ch("a"), 1), video(vid("n"), ch("n"), 1), video(vid("x"), ch("x"), 1),
      video(vid("m"), ch("m"), 1)].map((v) => [v.id, v])),
    subscriptions: { channels: [ch("a"), ch("n"), ch("m")].map((id) => ({ id, title: id === ch("a") ? "Alpha" : id })) },
    watches: [{ video_id: vid("n"), channel_id: ch("n"), kind: "opened", progress: null, at: iso(NOW), source: "page" }],
  };
  test("follows subscriptions and placements, and knows what you watched", () => {
    const feed = buildFeed(data, new Date(NOW));
    assert.deepEqual(feed.shelves.map((s) => [s.topic, s.items.map((i) => i.video.id), s.watched.map((i) => i.video.id)]),
      [["Football", [vid("a")], [vid("n")]], ["Unsorted", [vid("m")], []]]);
    assert.deepEqual(feed.failing, ["Alpha"]);
    assert.deepEqual(feed.today.map((p) => p.item.video.id), [vid("a")]);
  });
  test("the day number matches Python's date.toordinal()", () => {
    assert.equal(dayNumber(new Date(2026, 11, 9, 23, 30)), 739959);
  });
});
