// Settings: the feed's state, feed settings, backups, and "Sync now".
import { ext } from "./lib/compat.js";
import { exportFile, exportName, summary } from "./lib/datafile.js";
import { loadData } from "./lib/store.js";
import { settingsFrom } from "./lib/config.js";
import { stamp } from "./lib/render.js";

const $ = (id) => document.getElementById(id);
const WAIT_MS = 60 * 1000;
let chosen = null;

// Always ends with an answer: the reply, the error, or "no answer" after 60 seconds.
function ask(message) {
  const reply = ext.runtime.sendMessage(message).catch((error) => ({ error: String(error.message || error) }));
  const late = new Promise((resolve) => setTimeout(() => resolve({ error: "No answer after 60 seconds." }), WAIT_MS));
  return Promise.race([reply, late]);
}

function describeSync(result) {
  if (!result) return "No sync yet.";
  if (result.error) return result.error;
  const lines = [`Last sync: ${new Date(result.at).toLocaleString()}`, `History: ${result.history}`,
    `Subscriptions: ${result.subscriptions}`];
  return lines.join("\n");
}

function describeData(counts) {
  return `${counts.topics} topics, ${counts.channels} channels, ${counts.videos} videos, ${counts.watches} watch events`;
}

async function showFeed() {
  const data = await loadData(ext.storage.local);
  const updated = data.lastFetch ? `Updated ${stamp(new Date(data.lastFetch))}` : "Not updated yet";
  $("feed-status").textContent = `${describeData(summary(data))}.\n${updated}.`;
}

// ---- Feed settings: each change is saved at once.
const form = $("settings");

function showSettings(saved) {
  for (const [name, value] of Object.entries(settingsFrom(saved))) {
    const field = form.elements[name];
    if (field && field.type === "checkbox") field.checked = value;
    else if (field) field.value = value;
  }
}

// A checkbox gives true or false, a choice its text, and the rest a number.
function fieldValue(field) {
  if (field.type === "checkbox") return field.checked;
  return field.tagName === "SELECT" ? field.value : Number(field.value);
}

form.addEventListener("change", async (event) => {
  const field = event.target;
  const value = fieldValue(field);
  const result = await ask({ type: "saveSettings", settings: { [field.id]: value } });
  $("settings-status").textContent = result.error || "Saved.";
  if (result.error) showSettings((await ext.storage.local.get("settings")).settings);
});

async function load() {
  const { lastResult } = await ext.storage.local.get("lastResult");
  $("status").textContent = describeSync(lastResult);
  showSettings((await ext.storage.local.get("settings")).settings);
  await showFeed();
}

// Export: the file is made here and saved through a download link, so no extra permission is needed.
$("export").addEventListener("click", async () => {
  const data = await loadData(ext.storage.local);
  const blob = new Blob([JSON.stringify(exportFile(data))], { type: "application/json" });
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: exportName() });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60 * 1000);
  $("export-status").textContent = `Saved ${link.download}: ${describeData(summary(data))}.`;
});

$("update").addEventListener("click", async () => {
  $("feed-status").textContent = "Updating…";
  const result = await ask({ type: "refresh", force: true });
  await showFeed();
  if (result.error) $("feed-status").textContent += `\nCould not update: ${result.error}`;
});

$("file").addEventListener("change", async () => {
  const file = $("file").files[0];
  chosen = null;
  $("import").hidden = true;
  if (!file) return;
  try {
    chosen = JSON.parse(await file.text());
    $("import-status").textContent = `${file.name}: ${describeData(summary(withDefaults(chosen)))}.`;
    $("import").hidden = false;
  } catch (error) {
    $("import-status").textContent = `Could not read ${file.name}: ${error.message}`;
  }
});

// The file's own counts, for a look before importing.
function withDefaults(raw) {
  const videos = Array.isArray(raw.videos) ? raw.videos : [];
  return {
    topics: Array.isArray(raw.topics) ? raw.topics : [],
    subscriptions: raw.subscriptions,
    videos: Object.fromEntries(videos.map((video, index) => [index, video])),
    watches: Array.isArray(raw.watches) ? raw.watches : [],
  };
}

$("import").addEventListener("click", async () => {
  $("import").hidden = true;
  $("import-status").textContent = "Importing…";
  const result = await ask({ type: "import", data: chosen });
  $("import-status").textContent = result.error || `Imported: ${describeData(result.summary)}. The feed now updates.`;
  await showFeed();
});

$("now").addEventListener("click", async () => {
  $("status").textContent = "Syncing…";
  $("status").textContent = describeSync(await ask({ type: "syncNow" }));
});

ext.storage.onChanged.addListener((changes) => {
  if (changes.lastFetch) showFeed();
});

load();
