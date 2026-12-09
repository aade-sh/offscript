import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { channelInterest, interestFactor, latestWatches, tasteFrom, topicAttention } from "../lib/taste.js";
import { DAY_MS, NOW } from "./helpers.mjs";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const watch = (video, channel, daysAgo) => ({ video_id: video, channel_id: channel, at: NOW - daysAgo * DAY_MS });

describe("interest", () => {
  test("rises to a cap of one and a half", () => {
    assert.equal(interestFactor(0), 1);
    close(interestFactor(1.5), 1.25);
    assert.equal(interestFactor(3), 1.5);
    assert.equal(interestFactor(40), 1.5);
  });
  test("a watch counts half after 60 days", () => {
    close(channelInterest([watch("a", "A", 0)], NOW).get("A"), interestFactor(1));
    close(channelInterest([watch("a", "A", 60)], NOW).get("A"), interestFactor(0.5));
  });
  test("a video counts once, at its latest watch", () => {
    const latest = latestWatches([watch("a", "A", 10), watch("a", "A", 2), watch("b", "A", 5)]);
    assert.deepEqual(latest.map((w) => [w.video_id, w.at]).sort(), [["a", NOW - 2 * DAY_MS], ["b", NOW - 5 * DAY_MS]]);
  });
});

describe("attention", () => {
  test("counts recent watches per topic and skips channels you do not follow", () => {
    const topicOf = new Map([["A", "Football"], ["B", "Maths"]]);
    const watches = [watch("a1", "A", 0), watch("a2", "A", 7), watch("b1", "B", 40), watch("x1", "X", 0)];
    const attention = topicAttention(watches, topicOf, NOW);
    assert.deepEqual([...attention.keys()], ["Football"], "Maths is older than 30 days; X is not followed");
    close(attention.get("Football"), 1.5);
  });
});

describe("taste", () => {
  test("no history is neutral", () => {
    const taste = tasteFrom(null, new Map([["A", "T"]]), NOW);
    assert.equal(taste.interestOf("A"), 1);
    assert.equal(taste.attention.size, 0);
    assert.equal(taste.watched.size, 0);
  });
  test("unwatched channels stay neutral until the history covers 90 days", () => {
    const short = { watches: [watch("a", "A", 12)], watched: new Set() };
    const long = { watches: [watch("a", "A", 12), watch("b", "A", 95)], watched: new Set() };
    assert.equal(tasteFrom(short, new Map(), NOW).interestOf("Never"), 1);
    assert.equal(tasteFrom(long, new Map(), NOW).interestOf("Never"), 0.85);
  });
  test("keeps the watched list", () => {
    assert.deepEqual(tasteFrom({ watches: [], watched: new Set(["v1"]) }, new Map(), NOW).watched, new Set(["v1"]));
  });
});
