// The topics editor: what it shows (editorModel) and its HTML (renderEditor).
//
// It shows the topics as the feed uses them: your topics in order, each with its channels
// (followed channels only, once the subscription list is known), then Unsorted. Channels
// in Unsorted get the best-matching topic as a suggestion.

import { feedConfig } from "./build.js";
import { GEAR } from "./icons.js";
import { UNSORTED, channelIds, makeConfig } from "./config.js";
import { channelWords, confident, guesses, vectors } from "./place.js";
import { knownTopics } from "./refresh.js";
import { escapeHtml } from "./render.js";
import { channelTitles } from "./store.js";

export function editorModel(data) {
  const own = makeConfig(data.settings, data.topics);
  const config = feedConfig(data);
  const names = data.topics.map((topic) => topic.name).filter((name) => name !== UNSORTED);
  const describe = describer(data, channelIds(own));
  const suggest = suggester(data, own, new Set(names));
  const topics = config.topics
    .filter((topic) => topic.name !== UNSORTED)
    .map((topic) => ({ name: topic.name, halfLife: topic.half_life_days, editable: names.includes(topic.name),
      channels: sorted(topic.channels.map(describe)) }));
  const unsortedIds = config.topics.filter((topic) => topic.name === UNSORTED).flatMap((topic) => topic.channels);
  const unsorted = sorted(unsortedIds.map((id) => ({ ...describe(id), suggestion: suggest(id) })));
  return { topics, unsorted, names };
}

// A channel as the editor shows it: name, logo, and whether it was placed automatically.
function describer(data, inTopics) {
  const titles = channelTitles(data);
  return (id) => {
    const placed = data.placements[id];
    return { id, title: titles[id] || id, logo: data.logos[id] || "", auto: !inTopics.has(id) && Boolean(placed) && placed !== UNSORTED };
  };
}

// The best-matching topic for a channel, or null when nothing matches at all (a channel
// with no saved videos and no category). The word vectors are made only when first needed.
function suggester(data, own, names) {
  let vecs = null;
  const known = knownTopics(own, data.placements);
  return (id) => {
    vecs ||= vectors(channelWords(Object.values(data.videos)));
    const found = guesses(id, vecs, data.categories, known).filter((guess) => names.has(guess.topic) && guess.score > 0);
    return found.length ? { topic: found[0].topic, sure: Boolean(confident(found)) } : null;
  };
}

function sorted(channels) {
  return channels.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
}

// ---- HTML

export function renderEditor(model) {
  const sections = model.topics.map((topic) => topicSection(topic, model.names)).join("");
  return '<div class="bar"><b>Topics</b><span class="side"><a href="feed.html">Feed</a>' +
    `<a class="icon" href="options.html" title="Settings" aria-label="Settings">${GEAR}</a></span></div>` +
    '<main class="main editor">' +
    '<p class="intro">Your topics are the sections of the feed, in this order. Each channel is in one topic. ' +
    "Changes show in the feed at once.</p>" +
    '<form class="add" id="add-topic"><input name="name" maxlength="60" placeholder="New topic" aria-label="New topic name" required>' +
    '<button type="submit">Add topic</button></form><p class="msg" id="msg" role="status"></p>' +
    sections + unsortedSection(model.unsorted, model.names) + "</main>";
}

function topicSection(topic, names) {
  const name = escapeHtml(topic.name);
  const tools = topic.editable
    ? `<label>Fades over <input class="fade" type="number" min="0.5" max="365" step="0.5" value="${Number(topic.halfLife)}" ` +
      `aria-label="Days until a video in ${name} keeps half its freshness"> days</label>` +
      moveButtons(names.indexOf(topic.name), names.length) + '<button type="button" data-act="delete">Delete</button>'
    : "<span>Placed here automatically; this topic no longer exists.</span>";
  const head = topic.editable
    ? `<input class="name" value="${name}" maxlength="60" aria-label="Topic name">`
    : `<h2 class="name">${name}</h2>`;
  return `<section class="topic" data-topic="${name}"><div class="th">${head}${count(topic.channels)}</div>` +
    `<div class="controls">${tools}</div><ul class="chans">` +
    topic.channels.map((channel) => channelRow(channel, topic.name, names)).join("") + "</ul></section>";
}

// The first topic cannot move up, and the last cannot move down.
function moveButtons(index, count) {
  const off = (disabled) => (disabled ? " disabled" : "");
  return `<button type="button" data-act="up"${off(index === 0)}>Move up</button>` +
    `<button type="button" data-act="down"${off(index === count - 1)}>Move down</button>`;
}

function unsortedSection(channels, names) {
  if (!channels.length) return "";
  return `<section class="topic" data-topic="${UNSORTED}"><div class="th"><h2 class="name">${UNSORTED}</h2>${count(channels)}</div>` +
    '<div class="controls"><span>Channels in no topic. They show last in the feed, and never in Today.</span></div>' +
    '<ul class="chans">' + channels.map((channel) => channelRow(channel, UNSORTED, names)).join("") + "</ul></section>";
}

function count(channels) {
  return `<span class="count">${channels.length} channel${channels.length === 1 ? "" : "s"}</span>`;
}

function channelRow(channel, current, names) {
  const title = escapeHtml(channel.title);
  const note = channel.auto ? '<span class="cm">Placed automatically</span>' : "";
  const options = [...names, UNSORTED].map((name) =>
    `<option value="${escapeHtml(name)}"${name === current ? " selected" : ""}>${escapeHtml(name)}</option>`).join("");
  return `<li class="chan" data-channel="${escapeHtml(channel.id)}">${logo(channel)}` +
    `<span class="ct"><span class="cn">${title}</span>${note}</span><span class="pick">${suggestButton(channel.suggestion)}` +
    `<select class="to" aria-label="Topic for ${title}">${options}</select></span></li>`;
}

function suggestButton(suggestion) {
  if (!suggestion) return "";
  const topic = escapeHtml(suggestion.topic);
  const title = suggestion.sure ? "A clear match" : "The best match, but not a clear one";
  return `<button type="button" class="suggest" data-topic="${topic}" title="${title}">Move to ${topic}</button>`;
}

function logo(channel) {
  const letter = escapeHtml([...channel.title.trim()].slice(0, 1).join("").toUpperCase());
  if (!channel.logo) return `<span class="logo">${letter}</span>`;
  return `<span class="logo" data-letter="${letter}"><img loading="lazy" src="${escapeHtml(channel.logo)}" alt=""></span>`;
}
