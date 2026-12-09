import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cleanImport } from "../lib/datafile.js";
import { refresh } from "../lib/refresh.js";
import { DAY_MS, NOW, ch, fakeArea, vid } from "./helpers.mjs";

const iso = (ms) => new Date(ms).toISOString();
const video = (id, channel, text, daysAgo = 1) => ({ id, channel_id: channel, channel_title: channel, title: text,
  published: iso(NOW - daysAgo * DAY_MS), views: 5, description: text, url: `https://www.youtube.com/watch?v=${id}` });
const FOOTBALL = "premier league derby goals tactics manager transfer striker";

describe("refresh", () => {
  const stored = () => ({
    topics: [{ name: "Football", half_life_days: 3, channels: [ch("a"), ch("b")] },
      { name: "Food", half_life_days: 30, channels: [ch("c")] }],
    subscriptions: { channels: [ch("a"), ch("b"), ch("c"), ch("n")].map((id) => ({ id, title: id })) },
    categories: { [ch("a")]: "Sports", [ch("b")]: "Sports", [ch("c")]: "Howto & Style" },
  });
  const feeds = {
    [ch("a")]: [video(vid("a"), ch("a"), FOOTBALL)],
    [ch("b")]: [video(vid("b"), ch("b"), `${FOOTBALL} pundit`)],
    [ch("c")]: [video(vid("c"), ch("c"), "recipe curry kitchen spices dinner baking")],
    [ch("n")]: [video(vid("n"), ch("n"), `${FOOTBALL} striker`)],
  };
  const fetchOne = async (id) => {
    if (!feeds[id]) throw new Error("404");
    return feeds[id];
  };

  test("reads every followed channel, keeps the videos, reads a category, and places the new channel", async () => {
    const area = fakeArea(stored());
    const asked = [];
    const readMany = async (latest) => {
      asked.push(...latest.map(([channel]) => channel));
      return { [ch("n")]: "Sports" };
    };
    const result = await refresh(area, { fetchOne, readMany, now: () => new Date(NOW) });
    assert.deepEqual(result, { channels: 4, videos: 4, failed: 0, skipped: 0, categories: 1, placed: 1 });
    assert.deepEqual(asked, [ch("n")], "only channels with no category yet");
    assert.equal(Object.keys(area.store.videos).length, 4);
    assert.equal(area.store.lastFetch, iso(NOW));
    assert.deepEqual(area.store.placements, { [ch("n")]: "Football" });
  });

  test("an offline run records failures but does not count as an update", async () => {
    const area = fakeArea(stored());
    const result = await refresh(area, { fetchOne: async () => { throw new Error("offline"); }, readMany: async () => ({}) });
    assert.equal(result.failed, 4);
    assert.equal(area.store.lastFetch, undefined);
    assert.equal(area.store.status[ch("a")].error, "offline");
  });

  test("a run that YouTube slowed down reads no watch pages, and keeps the rest for later", async () => {
    const area = fakeArea(stored());
    const slow = async () => { throw Object.assign(new Error("HTTP 429"), { status: 429 }); };
    let read = false;
    const now = () => new Date(NOW);
    const result = await refresh(area, { fetchOne: slow, readMany: async () => { read = true; return {}; }, now });
    assert.ok(result.skipped >= 0 && result.failed >= 3 && !read);
    assert.ok(area.store.lastAttempt, "the attempt is recorded, so the next one waits");
    assert.deepEqual(area.store.lastRun, { at: area.store.lastAttempt, channels: 4, ok: 0, failed: 4, skipped: 0 },
      "four channels: all were asked before the third refusal came back");
  });

  test("without a subscription list, the topics' channels are read", async () => {
    const area = fakeArea({ topics: stored().topics });
    const result = await refresh(area, { fetchOne, readMany: async () => ({}) });
    assert.equal(result.channels, 3);
  });
});

describe("import", () => {
  const file = {
    format: "offscript", version: 1,
    settings: { per_shelf: 10, today_size: "eight", unknown: 1 },
    topics: [{ name: " Football ", half_life_days: 3, channels: [ch("a"), "bad"] }, { name: "", channels: [] }],
    placements: { [ch("n")]: "Football", bad: "Food" },
    categories: { [ch("a")]: "Sports", [ch("z")]: null },
    logos: { [ch("a")]: "https://yt3.ggpht.com/abc=s176", [ch("b")]: "https://evil.example/x.png" },
    videos: [video(vid("a"), ch("a"), "t"), { id: "bad" }, { ...video(vid("b"), ch("a"), "t"), published: "nope" }],
    subscriptions: { at: "2026-12-08T00:00:00Z", channels: [{ id: ch("a"), title: "A", logo: null }] },
    watches: [
      { video_id: vid("a"), channel_id: ch("a"), kind: "progress", progress: 0.9, at: iso(Date.now()), source: "extension" },
      { video_id: vid("a"), channel_id: null, kind: "opened", progress: null, at: iso(Date.now()), source: "page" },
      { video_id: vid("a"), kind: "liked", at: iso(Date.now()), source: "page" },
    ],
  };
  test("keeps what is valid and drops the rest", () => {
    const { data, summary } = cleanImport(file);
    assert.deepEqual(data.settings, { per_shelf: 10 });
    assert.deepEqual(data.topics, [{ name: "Football", half_life_days: 3, channels: [ch("a")] }]);
    assert.deepEqual(data.placements, { [ch("n")]: "Football" });
    assert.deepEqual(data.categories, { [ch("a")]: "Sports", [ch("z")]: null });
    assert.deepEqual(data.logos, { [ch("a")]: "https://yt3.ggpht.com/abc=s176" });
    assert.deepEqual(Object.keys(data.videos), [vid("a")]);
    assert.equal(data.watches.length, 2);
    assert.deepEqual(summary, { topics: 1, channels: 1, videos: 1, watches: 2 });
  });
  test("files from before the name changed still import", () => {
    assert.ok(cleanImport({ ...file, format: "better-youtube" }).data);
  });
  test("refuses a file that is not a data file", () => {
    assert.ok(cleanImport({ hello: 1 }).error);
    assert.ok(cleanImport(null).error);
  });
});
