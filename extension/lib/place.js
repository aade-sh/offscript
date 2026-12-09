// Put a new channel on its best-matching shelf, or in Unsorted when unsure.
//
// A new channel is compared with each topic in two ways:
//
// - words: the words of its video titles and descriptions against the words of the
//   topic's channels (TF-IDF weights, cosine similarity);
// - category: YouTube's own category for its videos (such as "Sports" or "Education")
//   against the share of the topic's channels in the same category.
//
// score = words + 0.5 x category share. The best topic wins only when it beats the
// second by MIN_MARGIN. Tested on 101 channels, one at a time: about 1 in 5 cleared the
// margin, and 19 of those 20 landed on the topic their owner chose. The others go to
// Unsorted.
//
// Vectors are Maps (word -> weight), so words such as "constructor" are safe keys.

export const CATEGORY_WEIGHT = 0.5;
export const MIN_MARGIN = 0.2;
const WORD = /[\p{L}\p{Nl}\p{No}]{3,}/gu;
const STOP = new Set(
  `the and for with you your this that are was from have not but what all how why who when
  can will one our out new get just more about video videos channel subscribe watch follow
  instagram twitter facebook tiktok patreon http https www com support join merch sponsor
  links link use code free here also into than then them they their there these those its has
  had been were would could should very like make made over only some such most other any each`.split(/\s+/),
);

export function words(text) {
  return (text.toLowerCase().match(WORD) || []).filter((word) => !STOP.has(word));
}

// channel -> Map(word -> count), from the titles and descriptions of its videos.
export function channelWords(videos) {
  const docs = new Map();
  for (const video of videos) {
    if (!docs.has(video.channel_id)) docs.set(video.channel_id, new Map());
    const doc = docs.get(video.channel_id);
    for (const word of words(`${video.title} ${video.description}`)) doc.set(word, (doc.get(word) || 0) + 1);
  }
  return docs;
}

// One TF-IDF vector of unit length for each channel.
export function vectors(docs) {
  const counts = new Map();
  for (const doc of docs.values()) for (const word of doc.keys()) counts.set(word, (counts.get(word) || 0) + 1);
  const idf = new Map([...counts].map(([word, count]) => [word, Math.log(docs.size / count)]));
  return new Map([...docs].map(([channel, doc]) => [channel, unit(weights(doc, idf))]));
}

function weights(doc, idf) {
  let total = 0;
  for (const count of doc.values()) total += count;
  total = total || 1;
  return new Map([...doc].map(([word, count]) => [word, (count / total) * idf.get(word)]));
}

function unit(vector) {
  let sum = 0;
  for (const value of vector.values()) sum += value * value;
  const norm = Math.sqrt(sum) || 1;
  return new Map([...vector].map(([word, value]) => [word, value / norm]));
}

function cosine(a, b) {
  let sum = 0;
  for (const [word, value] of a) sum += value * (b.get(word) || 0);
  return sum;
}

// Every topic, best match first. topicOf: the channels already on a topic (a Map).
// categories: channel -> category or null (a plain object).
export function guesses(channel, vecs, categories, topicOf) {
  const members = membersOf(channel, vecs, topicOf);
  const mine = vecs.get(channel) || new Map();
  const category = categories[channel] ?? null;
  const found = [...members].map(([topic, chans]) => ({ topic, score: score(mine, category, chans, vecs, categories) }));
  return found.sort((a, b) => b.score - a.score);
}

// Each topic's channels that have words, without the channel being placed.
function membersOf(channel, vecs, topicOf) {
  const members = new Map();
  for (const [other, topic] of topicOf) {
    if (other === channel || !vecs.has(other)) continue;
    if (!members.has(topic)) members.set(topic, []);
    members.get(topic).push(other);
  }
  return members;
}

function score(mine, category, chans, vecs, categories) {
  const profile = new Map();
  for (const other of chans) for (const [word, value] of vecs.get(other)) profile.set(word, (profile.get(word) || 0) + value);
  return cosine(mine, unit(profile)) + CATEGORY_WEIGHT * categoryShare(category, chans, categories);
}

function categoryShare(category, chans, categories) {
  if (category === null) return 0;
  const same = chans.filter((other) => (categories[other] ?? null) === category).length;
  return (same + 0.1) / (chans.length + 1);
}

// How far the best guess is ahead of the second.
export function margin(found) {
  return found.length >= 2 ? found[0].score - found[1].score : 0;
}

// The best guess, only when it clearly beats the second.
export function confident(found) {
  return margin(found) >= MIN_MARGIN ? found[0] : null;
}
