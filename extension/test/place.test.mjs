import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { UNSORTED, forFeed, topicOf } from "../lib/config.js";
import { channelWords, confident, guesses, margin, vectors, words } from "../lib/place.js";
import { knownTopics, placeNew } from "../lib/refresh.js";
import { config, video } from "./helpers.mjs";

const FOOTBALL = "premier league derby goals tactics manager transfer striker";
const COOKING = "recipe curry kitchen spices dinner baking bread oven";
const titled = (id, channel, text) => video(id, channel, 1, 1000, { title: text, description: text });

const CONFIG = config([["Football", 3, ["A", "B"]], ["Food", 30, ["C", "D"]]]);
const VIDEOS = [
  titled("a1", "A", FOOTBALL), titled("b1", "B", `${FOOTBALL} pundit`),
  titled("c1", "C", COOKING), titled("d1", "D", `${COOKING} chef`),
  titled("n1", "N", `${FOOTBALL} striker`), titled("m1", "M", "piano chords guitar song"),
];
const CATEGORIES = { A: "Sports", B: "Sports", C: "Howto & Style", D: "Howto & Style", N: "Sports", M: "Music" };

test("words skip short words, numbers, and stop words", () => {
  assert.deepEqual(words("The 10 best GOALS of 2026, subscribe for more!"), ["best", "goals"]);
  assert.deepEqual(words("Ça va très bien, Zürich"), ["très", "bien", "zürich"]);
});

describe("guesses", () => {
  const vecs = vectors(channelWords(VIDEOS));
  const known = topicOf(CONFIG);
  test("matching words and category win clearly", () => {
    const found = guesses("N", vecs, CATEGORIES, known);
    assert.equal(found[0].topic, "Football");
    assert.equal(confident(found), found[0]);
  });
  test("a channel like no topic is not placed", () => {
    assert.equal(confident(guesses("M", vecs, CATEGORIES, known)), null);
  });
  test("a channel is never compared with itself", () => {
    assert.equal(guesses("A", vecs, CATEGORIES, known)[0].topic, "Football", "B alone still makes Football the best");
  });
  test("a margin needs two guesses", () => {
    assert.equal(margin([{ topic: "Only", score: 0.9 }]), 0);
    assert.equal(confident([{ topic: "Only", score: 0.9 }]), null);
  });
});

describe("the feed's channels", () => {
  test("follow the subscription list", () => {
    const feed = forFeed(CONFIG, new Set(["A", "C", "D", "N", "M"]), { N: "Football" });
    assert.deepEqual(Object.fromEntries(feed.topics.map((t) => [t.name, t.channels])),
      { Football: ["A", "N"], Food: ["C", "D"], [UNSORTED]: ["M"] });
  });
  test("without a list, the topics are used as they are", () => {
    assert.equal(forFeed(CONFIG, null, {}), CONFIG);
  });
});

describe("placing new channels", () => {
  const data = (placements = {}) => ({
    topics: CONFIG.topics, settings: {}, placements, categories: CATEGORIES,
    videos: Object.fromEntries(VIDEOS.map((v) => [v.id, v])),
    subscriptions: { channels: [..."ABCDNM"].map((id) => ({ id, title: id })) },
  });
  test("a clear match is placed and the rest stay unsorted", () => {
    assert.deepEqual(placeNew(data()), { N: "Football" });
  });
  test("a kept placement is not decided again", () => {
    assert.deepEqual(placeNew(data({ N: "Food" })), { N: "Food" });
  });
  test("known topics: yours win over placements, and Unsorted is no topic", () => {
    const known = knownTopics(config([["Food", 30, ["N"]], [UNSORTED, 14, ["M"]]]), { N: "Football", X: "Football" });
    assert.deepEqual(Object.fromEntries(known), { N: "Food", X: "Football" });
  });
});
