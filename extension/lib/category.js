// YouTube's own category for a channel, such as "Sports" or "Education".
//
// RSS feeds do not carry it, so it is read once per channel from the watch page of its
// newest video, and kept. The page is large; reading stops soon after the category.
//
// YouTube blocks bursts of page reads for a while (an "unusual traffic" page). So each
// run reads at most READS_PER_RUN pages, one at a time with a pause, and stops at the
// first failure. The rest wait for later runs.

import { getStart } from "./net.js";

export const READS_PER_RUN = 5;
const PAUSE_MS = 2000;
const CATEGORY = /"category":"((?:[^"\\]|\\.)*)"/;
const WATCH_PAGE = "ytInitialPlayerResponse";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The category, or null when a real watch page shows none.
export async function readCategory(videoId, getPage = getStart) {
  const page = await getPage(`https://www.youtube.com/watch?v=${videoId}`, '"category":"');
  const found = page.match(CATEGORY);
  if (found) return JSON.parse(`"${found[1]}"`); // "&" becomes "&"
  if (!page.includes(WATCH_PAGE)) throw new Error("not a watch page (blocked or changed)");
  return null;
}

// channel -> category, from [channel, newest video id] pairs, in the given order.
export async function readCategories(latest, { getPage = getStart, pause = () => sleep(PAUSE_MS) } = {}) {
  const found = {};
  for (const [channel, video] of latest.slice(0, READS_PER_RUN)) {
    try {
      found[channel] = await readCategory(video, getPage);
    } catch {
      break;
    }
    await pause();
  }
  return found;
}
