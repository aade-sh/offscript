// The extension's background: it keeps the feed's data, and is the only part that writes it.
//
// - Every hour (and when the feed page opens with data older than an hour) it reads the
//   channels' RSS feeds.
// - When you open YouTube (at most every 30 minutes) the content script reads your history
//   and subscriptions pages, and this keeps what it found.
// - The feed shows inside YouTube (youtube.js), and the toolbar button opens it there.
// - The topics editor sends its edits here.
//
// Nothing leaves the browser except requests to YouTube itself.

import { ext, onMessage } from "./lib/compat.js";
import { cleanImport } from "./lib/datafile.js";
import { refresh } from "./lib/refresh.js";
import { checkSettings } from "./lib/config.js";
import { applyEdit } from "./lib/topics.js";
import {
  CHANNEL_ID, DATA_KEYS, VIDEO_ID, cleanChannels, mergeLogos, mergeWatches, progressEvents, replaceSubscriptions, update,
} from "./lib/store.js";

const area = ext.storage.local;
const MINUTE_MS = 60 * 1000;
const SYNC_EVERY_MS = 30 * MINUTE_MS;
const STALE_MS = 60 * MINUTE_MS; // the feed page refreshes older data
const ALARM = "refresh";
const ALARM_STALE_MS = 50 * MINUTE_MS; // the hourly alarm skips data refreshed since the last one
// After a run that got no feeds (offline, or YouTube asked to slow down), wait this long
// before trying again on your own, however often the feed page opens.
const RETRY_MS = 10 * MINUTE_MS;

// ---- Feeds

let running = null;

// One refresh at a time. A second request gets the one that is running.
function refreshNow() {
  if (!running) {
    running = refresh(area)
      .catch((error) => ({ error: String(error.message || error) }))
      .finally(() => { running = null; });
  }
  return running;
}

async function refreshIfOlder(maxAge) {
  const { lastFetch, lastAttempt } = await area.get(["lastFetch", "lastAttempt"]);
  if (within(lastFetch, maxAge)) return { fresh: true };
  if (within(lastAttempt, await retryAfter())) return { waiting: true };
  return refreshNow();
}

// After YouTube asked us to slow down, wait for the next hourly run; after other
// failures (offline), try again after 10 minutes.
async function retryAfter() {
  const { lastRun } = await area.get("lastRun");
  return lastRun && lastRun.skipped ? ALARM_STALE_MS : RETRY_MS;
}

function within(stamp, ms) {
  return Boolean(stamp) && Date.now() - Date.parse(stamp) < ms;
}

async function ensureAlarm() {
  if (!(await ext.alarms.get(ALARM))) ext.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: 60 });
}

// ---- History and subscriptions from YouTube

// At most one sync every 30 minutes. The slot is taken at once, so two YouTube tabs
// opened together do not both sync.
async function claimSync() {
  const { lastSync = 0 } = await area.get("lastSync");
  if (Date.now() - lastSync < SYNC_EVERY_MS) return false;
  await area.set({ lastSync: Date.now() });
  return true;
}

async function sync(message) {
  const now = new Date();
  const local = await keep(message, now);
  const result = { at: now.toISOString(), history: local.history, subscriptions: local.subscriptions };
  await area.set({ lastResult: result });
  if (local.added) refreshNow(); // new channels: get their videos now
  return result;
}

// Keep the history and the subscription list. Returns what happened, in words.
async function keep(message, now) {
  const events = progressEvents(message.history || []);
  const channels = cleanChannels(message.channels);
  const report = { history: events.length ? `kept ${events.length} videos` : "nothing found (signed out?)" };
  await update(area, ["watches", "subscriptions", "logos"], (current) => {
    const change = replaceSubscriptions(current.subscriptions, channels, now.toISOString());
    Object.assign(report, describe(change));
    return {
      ...(events.length ? { watches: mergeWatches(current.watches, events, now.getTime()) } : {}),
      ...(change.subscriptions ? { subscriptions: change.subscriptions, logos: mergeLogos(current.logos, channels) } : {}),
    };
  });
  return report;
}

function describe(change) {
  if (change.error) return { subscriptions: change.error, added: 0 };
  const count = change.subscriptions.channels.length;
  const text = `${count} channels (${change.added.length} new, ${change.removed.length} removed)`;
  return { subscriptions: text, added: change.added.length };
}

// "Sync now": run it in the YouTube tab you used last. Tabs that Firefox has unloaded are
// skipped, because no script runs in them, so they cannot answer.
async function syncNow() {
  const tabs = await ext.tabs.query({ url: "https://www.youtube.com/*", discarded: false });
  if (!tabs.length) return { error: "Open YouTube in a tab first." };
  const [tab] = tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  await area.set({ lastSync: Date.now() });
  try {
    return await ext.tabs.sendMessage(tab.id, { type: "runSync" });
  } catch (error) {
    return { error: `The YouTube tab did not answer (${error.message || error}). Reload it, then try again.` };
  }
}

// ---- The feed page

// A video opened from the feed counts as watched at once.
async function opened(message) {
  if (!VIDEO_ID.test(message.video_id || "")) return { error: "bad video id" };
  const event = {
    video_id: message.video_id,
    channel_id: CHANNEL_ID.test(message.channel_id || "") ? message.channel_id : null,
    kind: "opened",
    progress: null,
    at: new Date().toISOString(),
    source: "page",
  };
  await update(area, ["watches"], (current) => ({ watches: mergeWatches(current.watches, [event], Date.now()) }));
  return { ok: true };
}

// One edit from the topics editor, applied to the current topics.
async function editTopics(message) {
  let error = null;
  await update(area, ["topics", "placements", "settings"], (current) => {
    const result = applyEdit(current, message.edit);
    error = result.error || null;
    return error ? null : { topics: result.topics, placements: result.placements };
  });
  return error ? { error } : { ok: true };
}

// Change some feed settings; the rest stay.
async function saveSettings(message) {
  const checked = checkSettings(message.settings);
  if (checked.error) return checked;
  await update(area, ["settings"], (current) => ({ settings: { ...current.settings, ...checked.settings } }));
  return { ok: true };
}

// Replace all feed data with a data file's. The sync state stays.
async function importData(message) {
  const result = cleanImport(message.data);
  if (result.error) return result;
  await update(area, DATA_KEYS, () => result.data);
  refreshNow();
  return { summary: result.summary };
}

// ---- Wiring

const HANDLERS = {
  due: () => claimSync(),
  sync: (message) => sync(message),
  syncNow: () => syncNow(),
  status: () => area.get(["lastResult", "lastFetch"]),
  refresh: (message) => (message.force ? refreshNow() : refreshIfOlder(STALE_MS)),
  opened: (message) => opened(message),
  import: (message) => importData(message),
  editTopics: (message) => editTopics(message),
  saveSettings: (message) => saveSettings(message),
};

onMessage((message) => {
  const handler = HANDLERS[message && message.type];
  return handler ? handler(message) : undefined;
});

// The toolbar button opens the feed inside YouTube.
const FEED_URL = "https://www.youtube.com/feed/offscript";
ext.action.onClicked.addListener(() => ext.tabs.create({ url: FEED_URL }));

ext.alarms.onAlarm.addListener((alarm) => (alarm.name === ALARM ? refreshIfOlder(ALARM_STALE_MS) : undefined));

ext.runtime.onStartup.addListener(() => refreshIfOlder(STALE_MS));

// Versions before 0.4.0 kept a key and address for the Library on Cloudflare, which is gone.
const OLD_KEYS = ["key", "url"];
ext.runtime.onInstalled.addListener(() => area.remove(OLD_KEYS));

ensureAlarm();
