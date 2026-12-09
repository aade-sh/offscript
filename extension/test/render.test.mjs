import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { failureNote, renderApp, stamp, when } from "../lib/render.js";
import { DAY_MS, NOW } from "./helpers.mjs";

const item = (id, channel, extra = {}) => ({
  video: { id, channel_id: channel, channel_title: extra.channelTitle || channel, title: extra.title || id,
    published: NOW - DAY_MS, views: 10, url: "" },
  score: 1, freshness: 1, standout: 1, interest: 1, older: false,
});
const SETTINGS = { calm_titles: true };

function feed(parts = {}) {
  const science = { topic: "Science & maths", halfLife: 45, items: [item("v1", "A"), item("v2", "B", { title: "a<b" })], watched: [] };
  return {
    shelves: [science], today: [{ topic: "Science & maths", item: science.items[0] }], settings: SETTINGS,
    failing: [], logos: { A: "https://yt3.ggpht.com/a=s176" }, watched: new Set(), lastFetch: null, ...parts,
  };
}
const page = (parts) => renderApp(feed(parts), new Date(NOW));

describe("the page", () => {
  test("one long page with a section per topic", () => {
    const html = page();
    assert.ok(html.includes('<section class="view" id="today">'));
    assert.ok(html.includes('<section class="view" id="topic-science-maths">'));
    assert.ok(html.includes('href="#topic-science-maths" data-view="topic-science-maths">Science<span class="n">1</span>'));
    assert.ok(html.includes("fades over 45 days"));
  });
  test("Today's picks are not repeated in their topic", () => {
    const html = page();
    assert.equal(html.split('data-id="v1"').length - 1, 1, "v1 is Today's pick");
    const topic = html.slice(html.indexOf('id="topic-science-maths"'));
    assert.ok(topic.includes('data-id="v2"') && !topic.includes('data-id="v1"'));
  });
  test("each video shows its channel's logo, or its first letter", () => {
    const html = page();
    assert.ok(html.includes('<span class="logo" data-letter="A"><img loading="lazy" src="https://yt3.ggpht.com/a=s176" alt=""></span>'));
    assert.ok(html.includes('<span class="logo">B</span>'));
  });
  test("escapes, and warns about failing channels", () => {
    const html = page({ failing: ["Bad <one>"] });
    assert.ok(html.includes("Science &amp; maths"));
    assert.ok(html.includes("a&lt;b"));
    assert.ok(html.includes("1 channel did not update in the last fetch: Bad &lt;one&gt;."));
  });
  test("after a run that YouTube slowed down, it says so instead of naming a few channels", () => {
    const lastRun = { at: "x", channels: 103, ok: 2, failed: 4, skipped: 97 };
    const html = page({ failing: ["A", "B", "C", "D"], lastRun });
    assert.ok(html.includes("YouTube asked us to slow down, so the last update stopped early. 101 of 103 channels"));
    assert.ok(!html.includes("did not update"));
    assert.ok(page({ failing: ["A"], lastRun: { ...lastRun, skipped: 0 } }).includes("1 channel did not update"));
  });
  test("inside YouTube, videos open in the whole tab; on its own page, in a new tab", () => {
    assert.ok(renderApp(feed(), new Date(NOW), { embedded: true }).includes('target="_top"'));
    assert.ok(!page().includes('target="_top"') && page().includes('target="_blank"'));
  });
  test("calm titles can be turned off", () => {
    const shouting = { topic: "T", halfLife: 3, items: [item("v9", "A", { title: "BIG NEWS today" })], watched: [] };
    assert.ok(page({ shelves: [shouting], today: [] }).includes("Big news today"));
    assert.ok(page({ shelves: [shouting], today: [], settings: { calm_titles: false } }).includes("BIG NEWS today"));
  });
  test("watched videos wait in a closed group, hidden while empty", () => {
    const shelf = { topic: "T", halfLife: 3, items: [item("v3", "A")], watched: [item("v4", "A")] };
    const html = page({ shelves: [shelf], today: [] });
    assert.ok(html.includes('<details class="watched"><summary>Watched · <span class="wn">1</span></summary><div class="entry" data-id="v4"'));
    assert.ok(page().includes('<details class="watched empty">'));
  });
  test("with nothing to show, it says how to start", () => {
    const html = page({ shelves: [], today: [] });
    assert.ok(html.includes("No videos yet."));
    assert.ok(!html.includes('id="today"'));
  });
});

describe("notes and times", () => {
  test("no note without failures; the note names the first five", () => {
    assert.equal(failureNote([]), "");
    const note = failureNote(["A", "B", "C", "D", "E", "F", "G"]);
    assert.ok(note.includes("7 channels did not update") && note.includes("and 2 more"));
  });
  test("relative for a week, then a date", () => {
    const now = new Date(2026, 11, 8, 12);
    const ago = (days) => now.getTime() - days * DAY_MS;
    assert.equal(when(ago(5 / 24), now), "today");
    assert.equal(when(ago(3 + 2 / 24), now), "3d ago");
    assert.equal(when(ago(26), now), "12 Nov");
    assert.equal(when(ago(400), now), "3 Nov 2025");
  });
  test("the update time reads like the old page's", () => {
    assert.equal(stamp(new Date(2026, 11, 9, 1, 3)), "Wed 09 Dec, 01:03");
  });
});
