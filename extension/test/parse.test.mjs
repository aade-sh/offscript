import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import vm from "node:vm";

const context = { console };
vm.createContext(context);
vm.runInContext(readFileSync(new URL("../parse.js", import.meta.url), "utf8"), context);
const { extractInitialData, historyItems, channelList, dayFromHeader } = context.BYParse;

const NOW = new Date(2026, 11, 8, 15, 30); // Tuesday 8 December 2026, local time
const day = (y, m, d) => new Date(y, m - 1, d).toISOString();
const CHANNEL = "UChturLXwYxwTOf_5krs0qvA";

function lockup(id, percent) {
  return { lockupViewModel: { contentId: id, contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
    metadata: { link: { browseEndpoint: { browseId: CHANNEL } } },
    contentImage: { overlays: [{ thumbnailOverlayProgressBarViewModel: { startPercent: percent } }] } } };
}
function section(label, contents) {
  return { itemSectionRenderer: { header: { itemSectionHeaderRenderer: { title: { simpleText: label } } }, contents } };
}
const HISTORY = { contents: { sectionListRenderer: { contents: [
  section("Today", [lockup("aaaaaaaaaaa", 42), { reelShelfRenderer: { items: [] } }]),
  section("Sunday", [{ videoRenderer: { videoId: "bbbbbbbbbbb",
    ownerText: { runs: [{ navigationEndpoint: { browseEndpoint: { browseId: CHANNEL } } }] },
    thumbnailOverlays: [{ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: 100 } }] } }]),
  section("Dec 1", [{ lockupViewModel: { contentId: "pppppppppp1", contentType: "LOCKUP_CONTENT_TYPE_PLAYLIST" } }, lockup("ccccccccccc")]),
  { itemSectionRenderer: { contents: [lockup("ddddddddddd", 5)] } },
] } } };

describe("dayFromHeader", () => {
  test("relative names", () => {
    assert.equal(dayFromHeader("Today", NOW).toISOString(), day(2026, 12, 8));
    assert.equal(dayFromHeader("Yesterday", NOW).toISOString(), day(2026, 12, 7));
    assert.equal(dayFromHeader("Sunday", NOW).toISOString(), day(2026, 12, 6));
    assert.equal(dayFromHeader("Wednesday", NOW).toISOString(), day(2026, 12, 2));
    assert.equal(dayFromHeader("Tuesday", NOW).toISOString(), day(2026, 12, 1));
  });
  test("dates, with the year when needed", () => {
    assert.equal(dayFromHeader("Dec 1", NOW).toISOString(), day(2026, 12, 1));
    assert.equal(dayFromHeader("Dec 25", NOW).toISOString(), day(2025, 12, 25));
    assert.equal(dayFromHeader("Jan 3, 2025", NOW).toISOString(), day(2025, 1, 3));
    assert.equal(dayFromHeader("1 Dec", NOW).toISOString(), day(2026, 12, 1));
    assert.equal(dayFromHeader("3 Jan 2025", NOW).toISOString(), day(2025, 1, 3));
    assert.equal(dayFromHeader("not a date", NOW), null);
    assert.equal(dayFromHeader("Foo 1, 2026", NOW), null);
    assert.equal(dayFromHeader("Feb 31", NOW), null);
  });
});

describe("historyItems", () => {
  test("reads videos with day, channel and progress; skips Shorts, playlists and groups without a date", () => {
    const items = JSON.parse(JSON.stringify(historyItems(HISTORY, NOW)));
    assert.deepEqual(items, [
      { video_id: "aaaaaaaaaaa", channel_id: CHANNEL, progress: 0.42, at: day(2026, 12, 8) },
      { video_id: "bbbbbbbbbbb", channel_id: CHANNEL, progress: 1, at: day(2026, 12, 6) },
      { video_id: "ccccccccccc", channel_id: CHANNEL, progress: 0, at: day(2026, 12, 1) },
    ]);
  });
});

describe("channelList", () => {
  test("each channel once, with its title and logo", () => {
    const thumbnail = { thumbnails: [{ url: "//yt3.ggpht.com/small=s88", width: 88 }, { url: "//yt3.ggpht.com/big=s176", width: 176 }] };
    const data = { contents: [
      { channelRenderer: { channelId: CHANNEL, title: { simpleText: "element14 presents" }, thumbnail } },
      { channelRenderer: { channelId: CHANNEL, title: { simpleText: "again" } } },
      { channelRenderer: { channelId: "UCBJycsmduvYEL83R_U4JriQ", title: { runs: [{ text: "Marques " }, { text: "Brownlee" }] } } },
    ] };
    assert.deepEqual(JSON.parse(JSON.stringify(channelList(data))), [
      { id: CHANNEL, title: "element14 presents", logo: "https://yt3.ggpht.com/big=s176" },
      { id: "UCBJycsmduvYEL83R_U4JriQ", title: "Marques Brownlee", logo: "" },
    ]);
  });
});

describe("extractInitialData", () => {
  test("finds the page data in HTML", () => {
    const html = '<script nonce="x">var ytInitialData = {"a":{"b":"};"}};</script><script>other()</script>';
    assert.deepEqual(JSON.parse(JSON.stringify(extractInitialData(html))), { a: { b: "};" } });
    assert.equal(extractInitialData("<html>signed out</html>"), null);
  });
});

// Your real pages, saved locally in data/ (not in git). Skipped where they are missing.
const SAMPLES = new URL("../../data/", import.meta.url);
const hasSamples = existsSync(new URL("sample-history.json", SAMPLES)) && existsSync(new URL("sample-channels.json", SAMPLES));
describe("real YouTube pages", { skip: !hasSamples && "no samples in data/" }, () => {
  test("history: every video has an id, a day, and progress from 0 to 1", () => {
    const data = JSON.parse(readFileSync(new URL("sample-history.json", SAMPLES), "utf8"));
    const items = historyItems(data, new Date(2026, 11, 8, 19, 40));
    assert.equal(items.length, 104);
    for (const item of items) {
      assert.match(item.video_id, /^[\w-]{11}$/);
      assert.ok(item.progress >= 0 && item.progress <= 1);
      assert.ok(!Number.isNaN(Date.parse(item.at)));
    }
    assert.ok(items.filter((i) => i.channel_id).length >= 100, "nearly all have a channel");
  });
  test("channels: all 103 subscriptions", () => {
    const data = JSON.parse(readFileSync(new URL("sample-channels.json", SAMPLES), "utf8"));
    const channels = channelList(data);
    assert.equal(channels.length, 103);
    assert.ok(channels.every((c) => /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\//.test(c.logo)), "every channel has a logo");
  });
});
