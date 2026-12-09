import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readCategories, readCategory, READS_PER_RUN } from "../lib/category.js";
import { readUntil, getText } from "../lib/net.js";
import { decodeText, feedQuery, fetchAll, fetchChannel, isShort, parseFeed } from "../lib/rss.js";

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"
      xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <link rel="self" href="http://www.youtube.com/feeds/videos.xml?playlist_id=UULFchannel"/>
 <title>Some Channel</title>
 <entry>
  <id>yt:video:abc123</id>
  <yt:videoId>abc123</yt:videoId>
  <yt:channelId>UCchannel</yt:channelId>
  <title>Tom &amp; Jerry&#39;s &quot;best&quot; &#x1F600;</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=abc123"/>
  <author><name>Some Channel</name><uri>https://www.youtube.com/channel/UCchannel</uri></author>
  <published>2026-12-06T20:48:09+00:00</published>
  <media:group>
   <media:title>Tom &amp; Jerry</media:title>
   <media:thumbnail url="https://i2.ytimg.com/vi/abc123/hqdefault.jpg" width="480" height="360"/>
   <media:description>About things.
Line two &lt;b&gt;</media:description>
   <media:community><media:starRating count="10" average="5.00"/><media:statistics views="5581776"/></media:community>
  </media:group>
 </entry>
 <entry>
  <yt:videoId>short1</yt:videoId>
  <yt:channelId>UCchannel</yt:channelId>
  <title>A short</title>
  <link rel="alternate" href="https://www.youtube.com/shorts/short1"/>
  <author><name>Some Channel</name></author>
  <published>2026-12-05T10:00:00+00:00</published>
 </entry>
</feed>
`;

describe("reading a feed", () => {
  test("reads all fields, decoded", () => {
    assert.deepEqual(parseFeed(FEED)[0], {
      id: "abc123",
      channel_id: "UCchannel",
      channel_title: "Some Channel",
      title: "Tom & Jerry's \"best\" 😀",
      published: "2026-12-06T20:48:09.000Z",
      views: 5581776,
      description: "About things.\nLine two <b>",
      url: "https://www.youtube.com/watch?v=abc123",
    });
  });
  test("an entry without a media group has defaults", () => {
    const short = parseFeed(FEED)[1];
    assert.equal(short.views, 0);
    assert.equal(short.description, "");
    assert.ok(isShort(short));
  });
  test("a page that is not a feed is an error", () => {
    assert.throws(() => parseFeed("<html>sorry</html>"), /not a feed/);
    assert.deepEqual(parseFeed("<feed></feed>"), []);
  });
  test("entities: unknown ones stay as they are", () => {
    assert.equal(decodeText("a &amp;amp; b &nope; &#65;"), "a &amp; b &nope; A");
  });
});

describe("feed address", () => {
  test("long videos use the UULF playlist; with Shorts, the channel feed", () => {
    assert.equal(feedQuery("UCabcdef", false), "playlist_id=UULFabcdef");
    assert.equal(feedQuery("UCabcdef", true), "channel_id=UCabcdef");
  });
});

describe("fetching", () => {
  test("a channel with no long-video playlist uses its full feed, without Shorts", async () => {
    const asked = [];
    const get = async (url) => {
      asked.push(url);
      return url.includes("playlist_id") ? { status: 404, text: "" } : { status: 200, text: FEED };
    };
    const videos = await fetchChannel("UCchannel", false, get);
    assert.deepEqual(videos.map((v) => v.id), ["abc123"]);
    assert.equal(asked.length, 2);
  });
  test("other HTTP errors are failures", async () => {
    await assert.rejects(fetchChannel("UCchannel", false, async () => ({ status: 500, text: "" })), /HTTP 500/);
  });
  test("one failed channel does not stop the others", async () => {
    const fetchOne = async (id) => {
      if (id === "UCbad") throw new Error("cut off");
      return parseFeed(FEED);
    };
    const { videos, errors } = await fetchAll(["UCgood", "UCbad"], false, fetchOne);
    assert.equal(videos.length, 2);
    assert.deepEqual(errors, { UCbad: "cut off" });
  });
  test("when YouTube asks to slow down three times, the run stops and the rest wait", async () => {
    let calls = 0;
    const fetchOne = async () => {
      calls++;
      throw Object.assign(new Error("HTTP 503"), { status: 503 });
    };
    const ids = Array.from({ length: 40 }, (_, i) => `UC${i}`);
    const { ok, errors, skipped } = await fetchAll(ids, false, fetchOne);
    assert.ok(calls <= 8, `${calls} requests`);
    assert.equal(ok.length + Object.keys(errors).length + skipped, 40);
    assert.ok(skipped >= 32);
  });
  test("a dropped connection gets another try, without cookies", async () => {
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push(init.credentials);
      if (seen.length === 1) throw new TypeError("NetworkError");
      return { status: 200, text: async () => FEED };
    };
    const reply = await getText("https://example.test/", { fetchImpl });
    assert.equal(reply.status, 200);
    assert.deepEqual(seen, ["omit", "omit"]);
  });
});

describe("categories", () => {
  const pause = async () => {};
  test("reads and unescapes the category", async () => {
    const page = '...{"microformat":{"category":"Science \\u0026 Technology","x":1}}';
    assert.equal(await readCategory("vid", async () => page), "Science & Technology");
  });
  test("stops at the first failure, so a block is not hammered", async () => {
    const pages = { v1: '"category":"Music"', v2: null, v3: '"category":"Sports"' };
    let calls = 0;
    const getPage = async (url) => {
      calls++;
      const page = pages[url.split("=").pop()];
      if (page === null) throw new Error("timed out");
      return page;
    };
    assert.deepEqual(await readCategories([["A", "v1"], ["B", "v2"], ["C", "v3"]], { getPage, pause }), { A: "Music" });
    assert.equal(calls, 2);
  });
  test("reads at most a few pages per run", async () => {
    const latest = Array.from({ length: 20 }, (_, i) => [`C${i}`, `v${i}`]);
    const found = await readCategories(latest, { getPage: async () => '"category":"Music"', pause });
    assert.equal(Object.keys(found).length, READS_PER_RUN);
  });
  test("a page that is not a watch page is a failure, not 'no category'", async () => {
    assert.deepEqual(await readCategories([["A", "v1"]], { getPage: async () => "<html>unusual traffic</html>", pause }), {});
    const plain = async () => "<script>var ytInitialPlayerResponse = {}</script>";
    assert.deepEqual(await readCategories([["A", "v1"]], { getPage: plain, pause }), { A: null });
  });
  test("a long page is read only until soon after the marker", async () => {
    const chunks = ["x".repeat(5000), '"category":"Music"', "y".repeat(5000), "z".repeat(50000)];
    let cancelled = false;
    const reader = {
      read: async () => (chunks.length ? { done: false, value: new TextEncoder().encode(chunks.shift()) } : { done: true }),
      cancel: async () => { cancelled = true; },
    };
    const text = await readUntil(reader, '"category":"');
    assert.ok(text.includes('"category":"Music"'));
    assert.ok(cancelled && chunks.length === 1, "the last chunk was never read");
  });
});
