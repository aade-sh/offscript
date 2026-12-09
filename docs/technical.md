# Technical notes

Offscript is a Manifest V3 extension for Firefox and Chrome, built from one folder,
`extension/`. It has no server. The decisions behind it are in [design.md](design.md).

## How it fits together

- **`youtube.js`** (on youtube.com) adds the Offscript entry to YouTube's left menu. At
  `youtube.com/feed/offscript` it shows `feed.html` in a frame, so YouTube's styles and
  scripts stay apart. If YouTube changes its menu, the worst case is a missing entry; the
  toolbar button still opens the feed.
- **`content.js`** and `parse.js` read your subscriptions and history pages, as you, when
  you open YouTube (at most every 30 minutes).
- **`background.js`** is the only part that writes stored data: feed reads, history sync,
  topic edits, settings, and import. The pages only read storage and send it messages.
- **`feed.js`** builds the feed from stored data (`lib/build.js`, under 10 ms for 1,500
  videos) and draws it (`lib/render.js`). `topics.js` is the topics editor, and
  `options.js` is Settings.

## Where the data comes from

- **Videos:** each channel's public RSS feed, every hour, and when the feed opens with data
  older than an hour. RSS has only a channel's latest 15 videos, so older ones are kept.
- **Subscriptions and history:** about the last 100 videos, with how far you got. A
  subscription list that would remove more than 20% of channels at once is refused.
- **Categories:** YouTube's category for a new channel, from the watch page of its newest
  video, at most 5 pages a run.

Feed and category reads carry no cookies. A run stops after YouTube answers "slow down"
(HTTP 429 or 503) three times. After a run that got no feeds, the next try waits 10
minutes, or 50 after a slowed run.

## The order

```
score = freshness × cadence × standout × interest
```

- **freshness** halves after each fade period of the video's topic.
- **cadence** gives less weight to channels that post a lot (×0.3 to ×2.0; one video a
  week is ×1.0).
- **standout** compares views to the channel's median (×0.5 to ×2.0; videos younger than 3
  days stay at ×1.0).
- **interest** gives up to ×1.5 to channels you watch. Once the history covers 90 days,
  channels you never watch get ×0.85.

A section takes at most `per_channel` videos from one channel. Videos older than 6 fade
periods only top up a section with fewer than `min_per_shelf` fresh videos. Today gives
half its places to the topics you watched least in the last 30 days; the rest rotate by
day. Code: `lib/rank.js` and `lib/taste.js`.

## Placing new channels

A channel in no topic goes to its best match, by TF-IDF over its video titles and
descriptions plus YouTube's category, only when that match beats the second by 0.2.
Otherwise it waits in Unsorted, with the match as a one-click suggestion. Tested on 101
channels: about 1 in 5 cleared the margin, and 19 of those 20 were right. Code:
`lib/place.js`.

## Firefox and Chrome

`manifest.json` is Firefox's. `chrome.py` writes the Chrome copy: a service worker instead
of background scripts, PNG icons, no Firefox settings, and unlimited storage (Chrome
otherwise allows 10 MB). `lib/compat.js` holds the only code difference. RSS is parsed with
regular expressions, because a Chrome service worker has no DOMParser.

## Try a change

- **Firefox:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary
  Add-on…**, and pick `extension/manifest.json`. It stays until Firefox restarts.
- **Chrome:** run `python3 extension/chrome.py`, open `chrome://extensions`, turn on
  **Developer mode**, choose **Load unpacked**, and pick `out/chrome/`.

## Test

```fish
node --test extension/test/*.test.mjs                          # the extension
python3 -m unittest discover -s extension/test -p "test_*.py"  # the build and release scripts
```

## Release

Raise `"version"` in `extension/manifest.json`, then:

- **Firefox:** `python3 extension/release.py --submit` sends the version to Mozilla for
  review (without `--submit`, it only shows what it would send). `python3 extension/sign.py`
  makes a private, unlisted build in `out/` instead. Both need an AMO API key in
  `data/amo.env` (`AMO_JWT_ISSUER`, `AMO_JWT_SECRET`).
- **Chrome:** `python3 extension/chrome.py` makes `out/offscript-for-youtube-chrome-<version>.zip`.
  Upload it in the Chrome Web Store's developer console.

The store texts, screenshots, and Chrome's privacy answers are in [store/](store/README.md).

## Code

```
extension/
  manifest.json       Manifest V3, Firefox's; chrome.py makes Chrome's from it
  background.js       the only writer of stored data
  youtube.js          the menu entry and the feed frame, on youtube.com
  content.js          reads your history and subscriptions pages (with parse.js)
  feed.html/js/css    the feed; embed.js keeps the pages in YouTube mode inside the frame
  topics.html/js/css  the topics editor
  options.html/js     Settings
  lib/                rss, rank, taste, place, tidy, config, render, icons, store, build,
                      refresh, topics, editor, datafile, net, category, compat
  chrome.py           builds the Chrome version
  sign.py             signs a private (unlisted) Firefox build
  release.py          submits a public Firefox version with its listing
  test/               tests
```

## History

Offscript started as "Better YouTube": a Python job built the page every hour and published
it to Cloudflare. On 2026-12-09 everything moved into the extension, and it was renamed
before the public release. Data files from "Better YouTube" still import. See design.md and
the git history.
