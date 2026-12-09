# Offscript for YouTube

Your YouTube feed, off the algorithm's script: a feed from your subscriptions, with one section per topic, inside YouTube. You set
the topics. The order does not favor only the newest videos, and your history widens the
feed instead of narrowing it.

It is a browser extension for Firefox and Chrome, from one source folder. Everything stays
in your browser: nothing runs anywhere else, and the only requests go to YouTube itself.

See [docs/design.md](docs/design.md) for the goals, behaviours, and plan.

## The feed

**Offscript** in YouTube's left menu (in the list with Home) opens the feed at
`youtube.com/feed/offscript`, a page YouTube itself does not have. The toolbar button
opens the same page. YouTube's top bar and menu stay; the feed fills the page and follows
YouTube's light or dark theme.

- **Today** comes first: one fresh, unwatched pick from each of 8 topics (`today_size`).
  Scores from different topics do not compare fairly, so topics take turns. Half the
  places go to the topics you watched least in the last 30 days. The other half rotate
  through the rest: each day starts where the day before stopped. Without history, all
  8 places rotate. Unsorted never takes part.
- **One long page:** Today, then one section per topic, in your order. Scroll through
  everything, or jump with the topic chips at the top; they show which section you are
  in. Today's picks are not listed again in their topic.
- **Layout** (in Settings): **Shelves** (the default) makes each section one row of cards
  that scrolls sideways, like YouTube's; **Grid** makes it a grid of cards, like YouTube's
  home page; **List** shows one video per line. Cards show the views and the age, like
  YouTube's.
- **Thumbnails** (in Settings): **Original** shows the picture the uploader chose;
  **Still frame** shows a picture from the video itself, which is calmer; **Off** shows
  no pictures: cards show the channel and the title, and the list shows each channel's
  round logo (from your subscriptions page, or its first letter).
- **Watched:** a video you mostly finished (80%, on any device) or opened from the feed
  does not take one of the 12 places. With cards, it goes to the end of its section,
  greyed, with YouTube's red bar. In the list, it goes into a closed "Watched · N" group
  at the end of its section. A video you open greys out at once and moves when you come
  back, so nothing jumps while you look.
- **Calmer titles:** SHOUTING words become normal words (`calm_titles`).
- A video opens in the same tab, like any YouTube link.

The feed page runs in a frame (an extension page that only youtube.com may show), apart from
YouTube's own styles and scripts. `extension/youtube.js` adds only the menu entry and that
frame. If YouTube changes its menu, the worst case is a missing entry; the toolbar button
still opens the feed.

## How the order works

Each video gets this score:

```
score = freshness × cadence × standout × interest
```

- **freshness**: halves after each fade-speed period of its topic (`half_life_days`). Use
  a small value for news and a large value for essays, so that good older videos stay.
- **cadence**: channels that post a lot get less weight, and channels that post rarely
  get more (from ×0.3 to ×2.0). One video a week is ×1.0.
- **standout**: views compared to the median of the same channel (×0.5 to ×2.0).
  Videos younger than 3 days stay at ×1.0.
- **interest**: from your watch history. Channels you watch get up to ×1.5 (full at about
  3 recent videos; a watch counts half after 60 days). Once the history covers 90 days,
  channels you follow but never watch get ×0.85. Without history, ×1.0.

Each section also has a limit of `per_channel` videos from one channel. A video older than
6 fade periods is an **older pick**: older picks only top up a section that has fewer than
`min_per_shelf` fresh videos, so a quiet topic does not go empty.

The code is in `extension/lib/`: `rank.js` (score, sections, Today) and `taste.js`
(interest, attention, watched).

## Where the data comes from

- **Subscriptions and history:** when you open youtube.com (at most every 30 minutes), the
  extension reads your subscriptions page and your history page (about the last 100
  videos, with how far you got), as you, in your browser. This includes what you watch in
  the YouTube app on your phone. Shorts are skipped. It never keeps an empty list, and it
  refuses a list that would remove more than 20% of channels at once. **Sync now** in
  Settings runs it at once, in the YouTube tab you used last.
- **Videos:** each channel's public RSS feed, every hour while Firefox runs, and when the
  feed opens with data older than an hour. RSS shows only the latest 15 videos of a
  channel, so the extension keeps older ones too; upload rates and view medians get
  better over time.
- **Categories:** YouTube's category for a new channel (such as "Sports"), read from the
  watch page of its newest video, at most 5 pages a run, one at a time.

Feed and category reads go without cookies, so YouTube cannot link them to your account.
They are gentle: when YouTube answers "slow down" (HTTP 429 or 503) three times in a run,
the run stops, and the other channels keep their saved videos until the next hourly run.
After a run that got no feeds at all (offline), the feed waits 10 minutes before it tries
again. A burst of about 200 page reads once got this connection YouTube's "unusual
traffic" page for a while.

## Topics

**Topics** (the tag icon at the top right of the feed; the gear beside it is Settings) is the topics editor. Add, rename, delete, and order
topics, set each topic's fade speed, and move a channel with its menu. Every change shows
in the feed at once.

A channel you follow that is in no topic is placed automatically when the match is clear:
by the words of its video titles and descriptions (TF-IDF) and by YouTube's category. It
goes on the best topic only when that topic beats the second by a margin of 0.2; the
choice is kept, so it does not move between runs. Otherwise it waits in **Unsorted**, where
the editor shows its best match as a one-click button. A channel you move to Unsorted
stays there. Tested on 101 channels, one at a time: about 1 in 5 cleared the margin, and
19 of those 20 landed on the right topic. See `extension/lib/place.js`.

A new user starts with every channel in Unsorted, and makes topics in the editor.

## Settings

- **Status** and **Update now**.
- **The feed:** the layout and thumbnails, videos per section and per channel, the
  top-up for quiet sections, Today's size, the fade speed of new topics, calm titles, and
  Shorts.
- **Back up and restore:** **Export data** saves everything (topics, settings, saved
  videos, history) as one JSON file; **Import data** replaces the extension's data with a
  file's. The data lives only in this Firefox profile, so export now and then. The file
  holds your watch history, so keep it private.
- **History and subscriptions:** the last sync, and **Sync now**.

## Install and sign

Mozilla signs it as an *unlisted* add-on: private, and not on the add-on site. Install the
signed file from `out/` in Firefox: `about:addons` → gear menu → **Install Add-on From
File…**. It needs Firefox 140 or newer. It declares no data collection, because nothing
leaves the browser.

**Sign a new version:** raise `"version"` in `extension/manifest.json` (each signing needs
a new one), then:

```fish
python3 extension/sign.py
```

It packs the extension, uploads it, waits for Mozilla's checks and signature (a few
minutes), and saves `out/offscript-for-youtube-<version>.xpi`. Install that over the old one;
your data and settings stay. It uses only Python's standard library and your AMO API key
in `data/amo.env` (`AMO_JWT_ISSUER`, `AMO_JWT_SECRET`), from
https://addons.mozilla.org/developers/addon/api/key/.

**Try a change without signing:** open `about:debugging#/runtime/this-firefox`, choose
**Load Temporary Add-on…**, and pick `extension/manifest.json`. A temporary add-on stays
until Firefox restarts.

## Chrome

`extension/manifest.json` is Firefox's. This builds the Chrome version from the same files:

```fish
python3 extension/chrome.py
```

It writes `out/chrome/` and `out/offscript-for-youtube-chrome-<version>.zip`. To use it: open
`chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and pick
`out/chrome/`. After a change, build again and click the reload arrow on the extension's
card. An unpacked extension stays installed; the zip is for the Chrome Web Store, later.

The Chrome copy differs only in its manifest: the background runs as a service worker,
the icons are PNG files (`extension/icons/`, made from `icon.svg`; Chrome cannot show SVG
icons), Firefox's own settings are left out, and it asks for unlimited storage, because
Chrome limits extension storage to 10 MB and the saved videos grow. Messages are answered
through `sendResponse`, the form both browsers accept (`lib/compat.js`).

Each browser keeps its own data. To start Chrome with your Firefox data, use **Export
data** in Firefox's Settings and **Import data** in Chrome's. Two browsers with the
extension both read the feeds every hour.

## Publish

The store listings (description, screenshots, promo tile, Chrome's privacy answers) are in
[docs/store/](docs/store/README.md). Mozilla's public add-on is submitted with
`python3 extension/release.py --submit` (without `--submit` it only shows what it would
send); the Chrome zip is uploaded by hand in the Chrome Web Store's developer console.

## Code

```
extension/
  manifest.json       Manifest V3, Firefox; chrome.py makes Chrome's from it
  chrome.py           builds the Chrome version (out/chrome/ and a zip)
  icons/              PNG icons for Chrome, made from icon.svg
  background.js       the only writer of stored data: feed reads, history sync, edits, import
  youtube.js          on youtube.com: the menu entry and the feed frame
  content.js          on youtube.com: reads your history and subscriptions pages (parse.js)
  feed.html/js/css    the feed page; embed.js keeps it in YouTube mode inside the frame
  topics.html/js/css  the topics editor
  options.html/js     Settings
  lib/                rss, rank, taste, place, tidy, config, render, store, build,
                      refresh, topics, editor, datafile, net, category, compat
  sign.py             signs a private (unlisted) version with Mozilla
  release.py          submits a public (listed) version to Mozilla, with the listing
  test/               tests
```

`lib/compat.js` holds the only difference between Firefox (`browser`) and Chrome
(`chrome`). Background code parses RSS with regular expressions, not DOMParser, which a
Chrome service worker does not have.

## Test

```fish
node --test extension/test/*.test.mjs                          # the extension
python3 -m unittest discover -s extension/test -p "test_*.py"  # the signing, release, and Chrome build scripts
```

## Privacy and license

Offscript keeps everything in your browser and sends nothing to anyone; see
[PRIVACY.md](PRIVACY.md). Questions and bugs: https://github.com/aade-sh/offscript/issues. MIT licensed; see [LICENSE](LICENSE). Offscript is not
affiliated with or endorsed by YouTube or Google.

## History

The project started as "Better YouTube". It was renamed Offscript for YouTube on
2026-12-09 before a public release: another add-on already has that name, and both stores
prefer the "<Name> for YouTube" form. Data files from before still import.

Until 2026-12-09, a Python job (first on a Raspberry Pi, then on the Mac) built the page
every hour and published it to Cloudflare: a Worker, KV for the page, and a D1 database
(the "Library") for history and subscriptions shared by the page, the extension, and the
job. All of it moved into the extension and was removed; see git history and
`docs/design.md`. The last copies of its data are in `data/` (not in git):
`library-backup-2026-12-09.sql` (the Library) and `extension-data.json` (the import file).
