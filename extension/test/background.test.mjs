import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ch, fakeArea, vid } from "./helpers.mjs";

const CHANNEL = ch("a");
let loads = 0;

// A fake Firefox around background.js: storage, messaging, tabs, alarms, and fetch.
async function load({ stored = {}, tabs = [], answer = async (id, message) => ({ sentTo: id, message }) } = {}) {
  const area = fakeArea(stored);
  const calls = [];
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  // compat.js reads globalThis.browser once, so each load fills in the same object.
  globalThis.browser ??= {};
  Object.assign(globalThis.browser, {
    storage: { local: area },
    runtime: { onMessage: on("message"), onStartup: on("startup"), onInstalled: on("installed"),
      getURL: (path) => `moz-extension://x/${path}` },
    tabs: {
      query: async (filter) => tabs.filter((tab) => !(filter.discarded === false && tab.discarded)),
      sendMessage: answer,
      create: async (options) => calls.push({ tab: options.url }),
    },
    action: { onClicked: on("click") },
    alarms: { onAlarm: on("alarm"), get: async () => null, create: (name, info) => calls.push({ alarm: name, info }) },
  });
  // No network: feed reads (from refreshes a test starts and does not wait for) fail at once.
  globalThis.fetch = async () => { throw new TypeError("no network in tests"); };
  await import(`../background.js?load=${++loads}`);
  // Like the browser: the listener answers through sendResponse after returning true.
  const send = (message) => new Promise((resolve) => {
    if (listeners.message(message, {}, resolve) !== true) resolve(undefined);
  });
  return { send, listeners, store: area.store, calls };
}

const history = [{ video_id: vid("a"), channel_id: CHANNEL, progress: 0.92, at: "2026-12-08T00:00:00.000Z" }];
const channels = [{ id: CHANNEL, title: "element14 presents", logo: "https://yt3.ggpht.com/a=s176" }];

describe("manifest", () => {
  test("the feed does not take over the new-tab page, and no popup is in the way of the toolbar button", async () => {
    const { readFileSync } = await import("node:fs");
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
    assert.equal(manifest.chrome_url_overrides, undefined);
    const war = manifest.web_accessible_resources[0];
    assert.deepEqual(war.matches, ["https://www.youtube.com/*"], "only YouTube may show the feed in a frame");
    assert.ok(war.resources.includes("feed.html"));
    assert.equal(manifest.action.default_popup, undefined);
    assert.equal(manifest.background.type, "module");
  });
});

describe("start", () => {
  test("sets the hourly alarm, and the toolbar button opens the feed", async () => {
    const ext = await load();
    assert.deepEqual(ext.calls[0], { alarm: "refresh", info: { delayInMinutes: 1, periodInMinutes: 60 } });
    await ext.listeners.click();
    assert.deepEqual(ext.calls[1], { tab: "https://www.youtube.com/feed/offscript" });
  });
});

describe("messages", () => {
  test("unknown messages get no answer, so another listener can answer them", async () => {
    const ext = await load();
    assert.equal(ext.listeners.message({ type: "nonsense" }, {}, () => {}), false);
  });
  test("a failure comes back as an error answer, not a hang", async () => {
    const ext = await load();
    const answer = await ext.send({ type: "import", data: null });
    assert.match(answer.error, /not an Offscript data file/);
  });
});

describe("update from an older version", () => {
  test("the old Library key and address are removed", async () => {
    const ext = await load({ stored: { key: "secret", url: "https://example.test", lastSync: 1 } });
    await ext.listeners.installed({ reason: "update" });
    assert.deepEqual(Object.keys(ext.store), ["lastSync"]);
  });
});

describe("when a sync is due", () => {
  test("once per 30 minutes", async () => {
    const ext = await load();
    assert.equal(await ext.send({ type: "due" }), true);
    assert.equal(await ext.send({ type: "due" }), false, "the slot is taken at once");
  });
  test("again after 30 minutes", async () => {
    const ext = await load({ stored: { lastSync: Date.now() - 31 * 60 * 1000 } });
    assert.equal(await ext.send({ type: "due" }), true);
  });
});

describe("sync", () => {
  test("keeps history, subscriptions, and logos in the browser", async () => {
    const ext = await load({ stored: { lastFetch: new Date().toISOString() } });
    const result = await ext.send({ type: "sync", history, channels });
    assert.equal(result.history, "kept 1 videos");
    assert.equal(result.subscriptions, "1 channels (1 new, 0 removed)");
    assert.equal(ext.store.watches[0].progress, 0.92);
    assert.deepEqual(ext.store.subscriptions.channels, channels);
    assert.deepEqual(ext.store.logos, { [CHANNEL]: channels[0].logo });
  });
  test("refuses a list that drops more than 20% of channels", async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `UC${String(i).padStart(22, "0")}`, title: "", logo: "" }));
    const ext = await load({ stored: { subscriptions: { at: "x", channels: many } } });
    const result = await ext.send({ type: "sync", history: [], channels: many.slice(0, 5) });
    assert.match(result.subscriptions, /would remove 5 of 10/);
    assert.equal(ext.store.subscriptions.channels.length, 10);
  });
});

describe("the feed page", () => {
  test("an opened video counts as watched", async () => {
    const ext = await load();
    assert.deepEqual(await ext.send({ type: "opened", video_id: vid("b"), channel_id: CHANNEL }), { ok: true });
    assert.equal(ext.store.watches[0].kind, "opened");
    assert.equal((await ext.send({ type: "opened", video_id: "x" })).error, "bad video id");
  });
  test("a refresh is skipped while the data is fresh", async () => {
    const ext = await load({ stored: { lastFetch: new Date().toISOString() } });
    assert.deepEqual(await ext.send({ type: "refresh" }), { fresh: true });
  });
  test("after a failed run, the page waits 10 minutes before it tries again", async () => {
    const ext = await load({ stored: { lastAttempt: new Date(Date.now() - 5 * 60 * 1000).toISOString() } });
    assert.deepEqual(await ext.send({ type: "refresh" }), { waiting: true });
  });
  test("settings changes keep the other settings", async () => {
    const ext = await load({ stored: { settings: { per_shelf: 10 } } });
    assert.deepEqual(await ext.send({ type: "saveSettings", settings: { today_size: 6 } }), { ok: true });
    assert.deepEqual(ext.store.settings, { per_shelf: 10, today_size: 6 });
    assert.ok((await ext.send({ type: "saveSettings", settings: { today_size: 99 } })).error);
  });
  test("after YouTube asked to slow down, the page waits for the hourly run", async () => {
    const at = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    const ext = await load({ stored: { lastAttempt: at, lastRun: { at, channels: 103, ok: 0, failed: 3, skipped: 100 } } });
    assert.deepEqual(await ext.send({ type: "refresh" }), { waiting: true });
  });
  test("topic edits are applied to the stored topics", async () => {
    const ext = await load({ stored: { topics: [{ name: "Old", half_life_days: 3, channels: [] }] } });
    assert.deepEqual(await ext.send({ type: "editTopics", edit: { type: "rename", topic: "Old", name: "New" } }), { ok: true });
    assert.equal(ext.store.topics[0].name, "New");
    assert.match((await ext.send({ type: "editTopics", edit: { type: "add", name: "new" } })).error, /already/);
  });
  test("import replaces the feed data but keeps the sync state", async () => {
    const ext = await load({ stored: { lastSync: 5, lastFetch: new Date().toISOString(), topics: [{ name: "Old" }] } });
    const result = await ext.send({ type: "import", data: { format: "offscript", version: 1, topics: [] } });
    assert.deepEqual(result.summary, { topics: 0, channels: 0, videos: 0, watches: 0 });
    assert.deepEqual(ext.store.topics, []);
    assert.equal(ext.store.lastSync, 5);
  });
});

describe("Sync now", () => {
  test("asks the YouTube tab used last, skipping unloaded tabs", async () => {
    const ext = await load({ tabs: [
      { id: 1, lastAccessed: 100 }, { id: 2, lastAccessed: 300, discarded: true }, { id: 3, lastAccessed: 200 },
    ] });
    assert.deepEqual(await ext.send({ type: "syncNow" }), { sentTo: 3, message: { type: "runSync" } });
  });
  test("says so when no tab can answer", async () => {
    const ext = await load({ tabs: [{ id: 1 }], answer: async () => { throw new Error("no receiver"); } });
    assert.match((await ext.send({ type: "syncNow" })).error, /did not answer \(no receiver\)/);
    assert.equal((await (await load()).send({ type: "syncNow" })).error, "Open YouTube in a tab first.");
  });
});
