import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { UNSORTED } from "../lib/config.js";
import {
  buildShelves, buildToday, cadenceFactor, freshness, median, pick, scoreVideo, standoutFactor, uploadsPerWeek,
} from "../lib/rank.js";
import { neutralTaste } from "../lib/taste.js";
import { DAY_MS, NOW, config, video } from "./helpers.mjs";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const stats = { medianViews: 1000, uploadsPerWeek: 1 };
const taste = (parts) => ({ ...neutralTaste(), ...parts, interestOf: (c) => parts.interest?.get(c) ?? 1 });

describe("factors", () => {
  test("freshness halves after one half-life", () => {
    close(freshness(14, 14), 0.5);
    close(freshness(0, 14), 1);
  });
  test("upload rate counts gaps between videos, with a floor", () => {
    close(uploadsPerWeek([0, 1, 2, 3, 4].map((week) => NOW - week * 7 * DAY_MS)), 1);
    close(uploadsPerWeek([NOW]), 0.1);
  });
  test("cadence favours rare channels", () => {
    close(cadenceFactor(1), 1);
    assert.ok(cadenceFactor(7) < 0.5);
    assert.equal(cadenceFactor(0.1), 2);
  });
  test("standout is neutral for new videos and rewards views above the median", () => {
    assert.equal(standoutFactor(10, 1000, 1), 1);
    close(standoutFactor(4000, 1000, 10), 2);
    close(standoutFactor(10, 1000, 10), 0.5);
  });
  test("median as Python computes it", () => {
    assert.equal(median([]), 0);
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 3, 2]), 2.5);
  });
  test("very old videos are marked older", () => {
    assert.equal(scoreVideo(video("old", "A", 100), stats, 14, NOW).older, true);
    assert.equal(scoreVideo(video("new", "A", 10), stats, 14, NOW).older, false);
  });
});

describe("pick", () => {
  test("limits videos per channel", () => {
    const scored = [0, 1, 2, 3, 4].map((i) => scoreVideo(video(`a${i}`, "A", i), stats, 14, NOW));
    scored.push(scoreVideo(video("b0", "B", 10), stats, 14, NOW));
    assert.deepEqual(pick(scored, 10, 2).map((item) => item.video.id), ["a0", "a1", "b0"]);
  });
  const fresh = [0, 1].map((i) => scoreVideo(video(`f${i}`, `C${i}`, 1), stats, 14, NOW));
  const older = [0, 1, 2, 3, 4].map((i) => scoreVideo(video(`o${i}`, `D${i}`, 200), stats, 14, NOW));
  test("a thin shelf is topped up with older videos after fresh ones", () => {
    const chosen = pick([...fresh, ...older], 12, 2, 4);
    assert.deepEqual(chosen.map((item) => item.older), [false, false, true, true]);
  });
  test("a full shelf gets no older videos", () => {
    assert.ok(!pick([...fresh, ...older], 12, 2, 2).some((item) => item.older));
  });
  test("older videos respect the channel cap", () => {
    const same = [0, 1, 2, 3, 4].map((i) => scoreVideo(video(`o${i}`, "D", 200), stats, 14, NOW));
    assert.equal(pick(same, 12, 2, 6).length, 2);
  });
});

describe("shelves", () => {
  test("unknown channels go to the Unsorted shelf, last", () => {
    const shelves = buildShelves([video("a", "A", 1), video("b", "B", 1)], config([["Science", 30, ["A"]]]), NOW);
    assert.deepEqual(shelves.map((shelf) => shelf.topic), ["Science", UNSORTED]);
  });
  test("a busy channel does not bury a rare one", () => {
    const busy = Array.from({ length: 14 }, (_, day) => video(`busy${day}`, "Busy", day));
    const rare = [video("rare0", "Rare", 2), video("rare1", "Rare", 90)];
    const items = buildShelves([...busy, ...rare], config([["T", 14, ["Busy", "Rare"]]], { per_channel: 10 }), NOW)[0].items;
    assert.equal(items[0].video.id, "rare0");
  });
});

describe("history", () => {
  const cfg = config([["T", 14, ["A", "B"]]], { per_shelf: 2, per_channel: 5, min_per_shelf: 0 });
  const videos = [video("a1", "A", 1), video("a2", "A", 2), video("a3", "A", 3), video("a9", "A", 9)];
  test("watched videos give their places to unwatched ones and go last", () => {
    const shelf = buildShelves(videos, cfg, NOW, taste({ watched: new Set(["a1", "a9"]) }))[0];
    assert.deepEqual(shelf.items.map((item) => item.video.id), ["a2", "a3"]);
    assert.deepEqual(shelf.watched.map((item) => item.video.id), ["a1"], "a9 would not have made the shelf");
  });
  test("a shelf with only watched videos stays", () => {
    const shelves = buildShelves(videos, cfg, NOW, taste({ watched: new Set(["a1", "a2", "a3", "a9"]) }));
    assert.deepEqual(shelves[0].items, []);
    assert.equal(shelves[0].watched.length, 2);
  });
  test("channels you watch move up", () => {
    const two = [video("a", "A", 1), video("b", "B", 1.5)];
    assert.deepEqual(buildShelves(two, cfg, NOW)[0].items.map((item) => item.video.id), ["a", "b"]);
    const boosted = buildShelves(two, cfg, NOW, taste({ interest: new Map([["B", 1.5]]) }))[0].items;
    assert.deepEqual(boosted.map((item) => item.video.id), ["b", "a"]);
    assert.equal(boosted[0].interest, 1.5);
  });
});

describe("Today", () => {
  // Six topics with fresh leads, one with only older videos, and Unsorted.
  const topics = Array.from({ length: 6 }, (_, i) => [`T${i}`, 14, [`C${i}`]]);
  const cfg = config([...topics, ["Old", 14, ["O"]]]);
  const videos = [...topics.map((_, i) => video(`v${i}`, `C${i}`, i + 0.5)), video("old", "O", 300), video("u", "U", 1)];
  const shelves = buildShelves(videos, cfg, NOW);
  const names = (size, day, attention) => new Set(buildToday(shelves, size, day, attention).map((p) => p.topic));
  test("skips Unsorted and topics with only older videos", () => {
    assert.deepEqual(names(10, 0), new Set(topics.map(([name]) => name)));
  });
  test("topics rotate, so two days cover all", () => {
    const first = names(3, 0);
    const second = names(3, 1);
    assert.equal(first.size, 3);
    assert.ok(![...first].some((name) => second.has(name)));
    assert.equal(new Set([...first, ...second]).size, 6);
  });
  test("the strongest pick comes first within a day", () => {
    const scores = buildToday(shelves, 6, 2).map((p) => p.item.freshness * p.item.standout * p.item.interest);
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  });
  test("no topics gives an empty Today", () => {
    assert.deepEqual(buildToday([], 8, 5), []);
  });
  test("the topics you watched least always get half the places", () => {
    const attention = new Map(topics.map(([name], i) => [name, i < 2 ? 0 : 5]));
    for (let day = 0; day < 6; day++) {
      const chosen = names(4, day, attention);
      assert.equal(chosen.size, 4);
      assert.ok(chosen.has("T0") && chosen.has("T1"), `day ${day}`);
    }
  });
});
