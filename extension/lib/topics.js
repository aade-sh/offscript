// Edits from the topics editor. Each one takes { topics, placements, settings } and
// returns the new { topics, placements }, or { error }.
//
// Unsorted is not a topic you edit: it holds the channels in no topic. Moving a channel
// there is kept as a placement ("Unsorted"), so automatic placing leaves it alone.

import { UNSORTED, settingsFrom } from "./config.js";
import { CHANNEL_ID } from "./store.js";

const MAX_NAME = 60;
const FADE_DAYS = [0.5, 365];

export function applyEdit(current, edit) {
  const action = EDITS[edit?.type];
  if (!action) return { error: "Unknown edit." };
  const state = {
    topics: structuredClone(current.topics || []),
    placements: { ...(current.placements || {}) },
    settings: settingsFrom(current.settings),
  };
  const error = action(state, edit);
  return error ? { error } : { topics: state.topics, placements: state.placements };
}

const EDITS = { move, rename, fade, add, remove, shift };

function find(state, name) {
  return state.topics.find((topic) => topic.name === name && name !== UNSORTED);
}

function isUnsorted(name) {
  return String(name).trim().toLowerCase() === UNSORTED.toLowerCase();
}

// A clean, unused topic name, or an error.
function checkName(state, raw, current = null) {
  const name = String(raw ?? "").trim();
  if (!name) return { error: "A topic needs a name." };
  if (name.length > MAX_NAME) return { error: `A topic name can have at most ${MAX_NAME} characters.` };
  if (isUnsorted(name)) return { error: `"${UNSORTED}" is kept for channels in no topic.` };
  return taken(state, name, current) ? { error: `There is already a topic named "${name}".` } : { name };
}

function taken(state, name, current) {
  return state.topics.some((topic) => topic.name.toLowerCase() === name.toLowerCase() && topic.name !== current);
}

// Put a channel on a topic, or in Unsorted.
function move(state, { channel, topic }) {
  if (!CHANNEL_ID.test(channel || "")) return "Unknown channel.";
  const target = find(state, topic);
  if (!target && topic !== UNSORTED) return "That topic does not exist any more.";
  for (const each of state.topics) each.channels = each.channels.filter((id) => id !== channel);
  place(state, channel, target);
  return null;
}

function place(state, channel, target) {
  if (!target) {
    state.placements[channel] = UNSORTED;
    return;
  }
  target.channels.push(channel);
  delete state.placements[channel];
}

function rename(state, { topic, name }) {
  const target = find(state, topic);
  if (!target) return "That topic does not exist any more.";
  const checked = checkName(state, name, topic);
  if (checked.error) return checked.error;
  target.name = checked.name;
  for (const [channel, placed] of Object.entries(state.placements)) {
    if (placed === topic) state.placements[channel] = checked.name;
  }
  return null;
}

// How fast the topic's videos fade: after this many days, a video keeps half its freshness.
function fade(state, { topic, days }) {
  const target = find(state, topic);
  const value = Number(days);
  if (!target) return "That topic does not exist any more.";
  if (!(value >= FADE_DAYS[0] && value <= FADE_DAYS[1])) return `Use ${FADE_DAYS[0]} to ${FADE_DAYS[1]} days.`;
  target.half_life_days = value;
  return null;
}

// A new, empty topic, before Unsorted.
function add(state, { name }) {
  const checked = checkName(state, name);
  if (checked.error) return checked.error;
  const topic = { name: checked.name, half_life_days: state.settings.default_half_life_days, channels: [] };
  const unsorted = state.topics.findIndex((each) => each.name === UNSORTED);
  state.topics.splice(unsorted < 0 ? state.topics.length : unsorted, 0, topic);
  return null;
}

// Delete a topic. Its channels go to Unsorted, and stay there until you move them.
function remove(state, { topic }) {
  const target = find(state, topic);
  if (!target) return "That topic does not exist any more.";
  state.topics = state.topics.filter((each) => each !== target);
  for (const channel of target.channels) state.placements[channel] = UNSORTED;
  for (const [channel, placed] of Object.entries(state.placements)) {
    if (placed === topic) state.placements[channel] = UNSORTED;
  }
  return null;
}

// Move a topic up (-1) or down (+1). Unsorted stays last.
function shift(state, { topic, by }) {
  const target = find(state, topic);
  if (!target) return "That topic does not exist any more.";
  const from = state.topics.indexOf(target);
  const to = from + Math.sign(Number(by));
  const neighbour = state.topics[to];
  if (!neighbour || neighbour.name === UNSORTED) return null;
  state.topics[from] = neighbour;
  state.topics[to] = target;
  return null;
}
