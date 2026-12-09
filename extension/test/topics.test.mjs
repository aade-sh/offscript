import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cleanImport, exportFile } from "../lib/datafile.js";
import { editorModel, renderEditor } from "../lib/editor.js";
import { loadData } from "../lib/store.js";
import { DEFAULT_SETTINGS, checkSettings, settingsFrom } from "../lib/config.js";
import { applyEdit } from "../lib/topics.js";
import { ch, fakeArea, vid } from "./helpers.mjs";

const [A, B, C, N, M] = ["a", "b", "c", "n", "m"].map(ch);
const state = () => ({
  topics: [
    { name: "Football", half_life_days: 3, channels: [A, B] },
    { name: "Food", half_life_days: 30, channels: [C] },
    { name: "Unsorted", half_life_days: 14, channels: [M] },
  ],
  placements: { [N]: "Football" },
  settings: { default_half_life_days: 10 },
});
const names = (result) => result.topics.map((topic) => topic.name);

describe("topic edits", () => {
  test("move a channel to another topic; a placed channel becomes yours", () => {
    const result = applyEdit(state(), { type: "move", channel: N, topic: "Food" });
    assert.deepEqual(result.topics[1].channels, [C, N]);
    assert.deepEqual(result.placements, {});
  });
  test("move a channel to Unsorted: it stays there, and automatic placing leaves it alone", () => {
    const result = applyEdit(state(), { type: "move", channel: A, topic: "Unsorted" });
    assert.deepEqual(result.topics[0].channels, [B]);
    assert.equal(result.placements[A], "Unsorted");
  });
  test("rename: placements follow; empty, taken, and Unsorted names are refused", () => {
    const result = applyEdit(state(), { type: "rename", topic: "Football", name: "  Football talk " });
    assert.deepEqual(names(result), ["Football talk", "Food", "Unsorted"]);
    assert.equal(result.placements[N], "Football talk");
    assert.match(applyEdit(state(), { type: "rename", topic: "Football", name: "food" }).error, /already a topic/);
    assert.match(applyEdit(state(), { type: "rename", topic: "Football", name: " " }).error, /needs a name/);
    assert.match(applyEdit(state(), { type: "rename", topic: "Football", name: "unsorted" }).error, /kept for channels/);
    assert.ok(applyEdit(state(), { type: "rename", topic: "Football", name: "FOOTBALL" }).topics, "its own name, new capitals");
  });
  test("fade speed in a sane range", () => {
    assert.equal(applyEdit(state(), { type: "fade", topic: "Food", days: "45" }).topics[1].half_life_days, 45);
    assert.ok(applyEdit(state(), { type: "fade", topic: "Food", days: 0 }).error);
    assert.ok(applyEdit(state(), { type: "fade", topic: "Food", days: "soon" }).error);
  });
  test("add a topic before Unsorted, with the default fade speed", () => {
    const result = applyEdit(state(), { type: "add", name: "Music" });
    assert.deepEqual(names(result), ["Football", "Food", "Music", "Unsorted"]);
    assert.equal(result.topics[2].half_life_days, 10);
    assert.deepEqual(names(applyEdit({ topics: [] }, { type: "add", name: "First" })), ["First"]);
  });
  test("delete a topic: its channels and placements go to Unsorted", () => {
    const result = applyEdit(state(), { type: "remove", topic: "Football" });
    assert.deepEqual(names(result), ["Food", "Unsorted"]);
    assert.deepEqual(result.placements, { [N]: "Unsorted", [A]: "Unsorted", [B]: "Unsorted" });
  });
  test("move topics up and down; Unsorted stays last and cannot be edited", () => {
    assert.deepEqual(names(applyEdit(state(), { type: "shift", topic: "Food", by: -1 })), ["Food", "Football", "Unsorted"]);
    assert.deepEqual(names(applyEdit(state(), { type: "shift", topic: "Food", by: 1 })), ["Football", "Food", "Unsorted"]);
    assert.ok(applyEdit(state(), { type: "remove", topic: "Unsorted" }).error);
    assert.ok(applyEdit(state(), { type: "nonsense" }).error);
  });
  test("an edit never changes what it was given", () => {
    const before = state();
    applyEdit(before, { type: "move", channel: A, topic: "Food" });
    assert.deepEqual(before, state());
  });
});

describe("feed settings", () => {
  test("known settings of the right type and range are kept; anything else is refused", () => {
    assert.deepEqual(checkSettings({ per_shelf: 8, calm_titles: false }), { settings: { per_shelf: 8, calm_titles: false } });
    assert.match(checkSettings({ per_shelf: 500 }).error, /per shelf: use 3 to 50/);
    assert.match(checkSettings({ per_shelf: "8" }).error, /Unknown setting/);
    assert.match(checkSettings({ colour: "red" }).error, /Unknown setting/);
    assert.match(checkSettings({ today_size: Number.NaN }).error, /today size/);
  });
  test("layout and thumbnails take one of their choices", () => {
    assert.deepEqual(checkSettings({ layout: "grid", thumbnails: "frame" }), { settings: { layout: "grid", thumbnails: "frame" } });
    assert.match(checkSettings({ layout: "mosaic" }).error, /layout: use shelves, grid, list/);
    assert.match(checkSettings({ thumbnails: true }).error, /Unknown setting/);
    assert.equal(DEFAULT_SETTINGS.layout, "shelves");
    assert.equal(DEFAULT_SETTINGS.thumbnails, "original");
  });
  test("stored settings with a bad value fall back to the default", () => {
    const settings = settingsFrom({ layout: "mosaic", thumbnails: "off", per_shelf: 500, today_size: 5 });
    assert.equal(settings.layout, "shelves");
    assert.equal(settings.thumbnails, "off");
    assert.equal(settings.per_shelf, DEFAULT_SETTINGS.per_shelf);
    assert.equal(settings.today_size, 5);
  });
});

describe("the editor page", () => {
  const FOOTBALL = "premier league derby goals tactics manager transfer striker";
  const video = (id, channel, text) => ({ id, channel_id: channel, channel_title: `${channel.slice(2, 3)} channel`, title: text,
    published: "2026-12-01T00:00:00.000Z", views: 1, description: text, url: "" });
  const data = {
    ...state(), settings: {}, categories: {}, logos: { [A]: "https://yt3.ggpht.com/a" },
    videos: Object.fromEntries([video(vid("a"), A, FOOTBALL), video(vid("b"), B, FOOTBALL), video(vid("c"), C, "curry recipe"),
      video(vid("n"), N, FOOTBALL), video(vid("x"), ch("x"), `${FOOTBALL} striker`)].map((v) => [v.id, v])),
    subscriptions: { channels: [A, B, C, N, M, ch("x")].map((id) => ({ id, title: id === B ? "<b>ee" : "" })) },
  };
  const model = editorModel(data);
  test("your topics with their channels, sorted by name, then Unsorted with suggestions", () => {
    assert.deepEqual(model.topics.map((t) => [t.name, t.channels.map((c) => c.title)]),
      [["Football", ["<b>ee", "a channel", "n channel"]], ["Food", ["c channel"]]]);
    assert.equal(model.topics[0].channels[2].auto, true, "placed automatically");
    assert.deepEqual(model.unsorted.map((c) => [c.id, c.suggestion?.topic]), [[M, undefined], [ch("x"), "Football"]]);
  });
  test("HTML: escaped names, one choice per topic, and the current topic selected", () => {
    const html = renderEditor(model);
    assert.ok(html.includes("&lt;b&gt;ee") && !html.includes("<b>ee"));
    assert.ok(html.includes('<option value="Food" selected>Food</option>'));
    assert.ok(html.includes(`data-channel="${ch("x")}"`) && html.includes('class="suggest" data-topic="Football"'));
    assert.equal(html.split("<section").length - 1, 3);
    assert.ok(html.includes('data-act="up" disabled>') && html.includes('data-act="down" disabled>'), "first and last");
  });
});

describe("data files", () => {
  test("an export imports back to the same data", async () => {
    const stored = {
      topics: state().topics, settings: { per_shelf: 10 }, placements: { [N]: "Football" },
      categories: { [A]: "Sports", [B]: null }, logos: { [A]: "https://yt3.ggpht.com/a=s88" },
      videos: { [vid("a")]: { id: vid("a"), channel_id: A, channel_title: "A", title: "T", published: "2026-12-01T00:00:00.000Z",
        views: 3, description: "D", url: "https://www.youtube.com/watch?v=x" } },
      subscriptions: { at: "2026-12-08T00:00:00.000Z", channels: [{ id: A, title: "A", logo: "" }] },
      watches: [{ video_id: vid("a"), channel_id: A, kind: "opened", progress: null, at: new Date().toISOString(), source: "page" }],
    };
    const data = await loadData(fakeArea(stored));
    const back = cleanImport(JSON.parse(JSON.stringify(exportFile(data)))).data;
    assert.deepEqual(back, { ...data, status: {}, lastFetch: null, lastRun: null });
  });
});
