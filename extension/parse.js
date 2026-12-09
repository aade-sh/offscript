// Reads YouTube's own page data (ytInitialData) from the history and channels pages.
// Used by the content script, and by the tests in Node.
(function (root) {
  "use strict";

  const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const CHANNEL_ID = /^UC[\w-]{22}$/;

  function extractInitialData(html) {
    const match = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    return match ? JSON.parse(match[1]) : null;
  }

  // Every value stored under `key`, anywhere in the tree.
  function* find(node, key) {
    if (Array.isArray(node)) {
      for (const item of node) yield* find(item, key);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [name, value] of Object.entries(node)) {
      if (name === key) yield value;
      yield* find(value, key);
    }
  }

  function first(values) {
    for (const value of values) return value;
    return undefined;
  }

  function text(node) {
    if (!node) return "";
    return node.simpleText || node.content || (node.runs || []).map((run) => run.text).join("");
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function daysBefore(day, count) {
    const result = new Date(day);
    result.setDate(result.getDate() - count);
    return result;
  }

  // History groups are headed "Today", "Yesterday", a weekday within the last week, or a
  // date such as "Dec 1" (this year) or "Dec 1, 2025".
  function dayFromHeader(label, now) {
    const today = startOfDay(now);
    const word = label.trim().toLowerCase();
    if (word === "today") return today;
    if (word === "yesterday") return daysBefore(today, 1);
    const weekday = WEEKDAYS.indexOf(word);
    if (weekday >= 0) return daysBefore(today, (today.getDay() - weekday + 7) % 7 || 7);
    return parseDate(label, today);
  }

  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const MONTH_DAY = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/; // "Dec 1", "Dec 1, 2025"
  const DAY_MONTH = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?(?:,?\s+(\d{4}))?$/; // "1 Dec", "1 Dec 2025"

  // Parsed by hand: browsers' own date parsing differs, and accepts nonsense.
  function parseDate(label, today) {
    const text = label.trim().toLowerCase();
    const a = text.match(MONTH_DAY);
    const b = a ? null : text.match(DAY_MONTH);
    const [monthName, dayText, yearText] = a ? [a[1], a[2], a[3]] : b ? [b[2], b[1], b[3]] : [];
    const month = MONTHS.indexOf(monthName);
    if (month < 0) return null;
    const date = new Date(Number(yearText || today.getFullYear()), month, Number(dayText));
    if (date.getMonth() !== month) return null; // such as "Feb 31"
    if (!yearText && date > today) date.setFullYear(date.getFullYear() - 1);
    return date;
  }

  function firstChannel(node) {
    for (const id of find(node, "browseId")) if (CHANNEL_ID.test(id)) return id;
    return null;
  }

  function share(percent) {
    const value = Number(percent);
    return Number.isFinite(value) ? Math.min(Math.max(value / 100, 0), 1) : 0;
  }

  // The newer video block.
  function fromLockup(lockup) {
    if (!lockup || lockup.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO") return null;
    const bar = first(find(lockup, "thumbnailOverlayProgressBarViewModel"));
    return { video_id: lockup.contentId, channel_id: firstChannel(lockup), progress: share(bar && bar.startPercent) };
  }

  // The older video block, still used now and then.
  function fromVideoRenderer(video) {
    if (!video || !video.videoId) return null;
    const resume = first(find(video, "thumbnailOverlayResumePlaybackRenderer"));
    return { video_id: video.videoId, channel_id: firstChannel(video), progress: share(resume && resume.percentDurationWatched) };
  }

  // Watched videos, newest first, each with the day it was watched and how far you got.
  // Shorts shelves are skipped.
  function historyItems(data, now) {
    const items = [];
    for (const section of find(data, "itemSectionRenderer")) {
      const header = section.header && section.header.itemSectionHeaderRenderer;
      const day = header ? dayFromHeader(text(header.title), now) : null;
      if (!day) continue;
      for (const entry of section.contents || []) {
        const item = fromLockup(entry.lockupViewModel) || fromVideoRenderer(entry.videoRenderer);
        if (item) items.push(Object.assign(item, { at: day.toISOString() }));
      }
    }
    return items;
  }

  // The channel's logo, largest size. YouTube writes it without "https:".
  function logoOf(channel) {
    const thumbs = (channel.thumbnail && channel.thumbnail.thumbnails) || [];
    const url = thumbs.length ? String(thumbs[thumbs.length - 1].url || "") : "";
    return url.startsWith("//") ? "https:" + url : url;
  }

  // Your subscriptions, each once, with a logo.
  function channelList(data) {
    const seen = new Set();
    const channels = [];
    for (const channel of find(data, "channelRenderer")) {
      if (!channel.channelId || seen.has(channel.channelId)) continue;
      seen.add(channel.channelId);
      channels.push({ id: channel.channelId, title: text(channel.title), logo: logoOf(channel) });
    }
    return channels;
  }

  root.BYParse = { extractInitialData, historyItems, channelList, dayFromHeader };
})(globalThis);
