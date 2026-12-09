# Offscript for YouTube: design

(Called "Better YouTube" until 2026-12-09.)

Status: agreed scope, December 2026. Since phase 5, everything runs in the Firefox
extension. This document has no implementation details.
It says what the feed must do and why. It does not say how.

## 1. Problem

YouTube's home feed favors what is new and what you watched last. A few loud channels
and your latest binge push everything else out. You follow about 100 channels across
many interests, but you see only a thin slice of them.

## 2. Idea

A personal YouTube feed, sorted by your interests, that widens what you see instead
of narrowing it. You set the shelves. The rules are open. It learns from your history
without becoming a bubble.

## 3. Objectives

| #  | Objective | It works when… |
|----|-----------|----------------|
| O1 | **Breadth.** Each visit shows all your interests. | Your week's watching spreads across many topics, not 2 or 3. |
| O2 | **Balance.** No channel or topic takes over. Quiet channels stay visible. | Channels that post monthly still get seen. |
| O3 | **Right freshness per topic.** News fades fast. Essays last. | Good older videos still surface. Stale reactions do not. |
| O4 | **Control and clarity.** The rules are simple and written down, and you can change them. | You never wonder why a video is in the feed. |
| O5 | **Low effort.** It stays current by itself on your phone and laptop. | You open it without upkeep. |
| O6 | **Memory that widens.** It records what you watch and uses it to balance the feed. | Watched videos step back, and neglected interests come back. |
| O7 | **Discovery** (later). It finds creators near the ones you like. | You follow new channels that came from the feed. |

## 4. Out of scope

- A video player. Videos play on YouTube.
- Other users. The feed is for one person.
- Privacy as a goal.
- Shorts, live streams, and YouTube Music.
- Sources other than YouTube.
- TV. You watch on phone and laptop.
- Endless scroll and mood guessing. The feed is short, and you pick the shelf.
- Comments, likes, and social features.

## 5. Behaviours

### Opening the feed

- The page is made for phones first. It also works on a laptop.
- A **Today** shelf comes first. It is a short mix of the best videos from all
  topics. It favors topics you have not watched lately.
- Your topic shelves follow, in your order. Each has about 12 videos, with at most
  2 from one channel.
- On a phone, a video opens in the YouTube app.

### Order inside a shelf

Four plain factors decide the order:

1. **Freshness for this topic.** Each shelf has its own fade speed.
2. **Channel pace.** Channels that post rarely get more weight. Busy channels get less.
3. **Standout.** A video with more views than its channel usually gets moves up.
4. **Your interest in the channel.** Channels you watch move up a little. Channels you
   follow but never watch move down a little. This uses months of history, not days,
   and its effect has a cap.

History may only widen or balance the feed. It must never narrow it.

The page does not show a reason on each video. [technical.md](technical.md) explains the rules.

### Watched videos

- "Watched" means mostly finished.
- Until the feed can see watch progress (phase 4), a video you open from the feed
  counts as watched.
- A watched video is greyed out and moves to the end of its shelf. It is not removed.

### Your actions

| Action | Result |
|--------|--------|
| Open a video | It counts as watched (until phase 4). |
| Not interested | The video goes away. |
| Less of this channel | The channel moves down. |
| Move a channel to another shelf | It shows there at the next refresh. |
| Add a channel (paste a link) | It goes to its best-matching shelf at the next refresh. |
| Remove a channel | It goes away at the next refresh. |

### Automatic behaviour

- The feed refreshes several times a day by itself.
- A new channel goes to the shelf whose channels post the most similar videos. If no
  shelf is a clear match, it goes to **Unsorted** and the feed tells you.
- If one channel fails to update, the rest of the feed still works. The page shows a
  small warning.
- If a shelf has nothing new, it shows good older videos instead of going empty.

### Discovery (phase 3)

- At most about 1 video in 5 comes from a channel you do not follow.
- Each one is marked **New** and shows its reason, for example "Map Men recommends
  this channel, and it showed next to 3 City Beautiful videos."
- A channel needs your own history, or at least 2 of the other sources below, before it
  can appear.
- If you dismiss a suggested channel, it stays hidden for a few months (start with 3),
  then it can come back.
- Channels you watch often but do not follow appear as follow suggestions.

Discovery sources, strongest first:

1. **Your history:** channels you watch but do not follow.
2. **Creators' own picks:** channels that a creator recommends on their channel page.
3. **Collaborations:** guests and @mentions in your channels' video titles and descriptions.
4. **YouTube's related videos:** what YouTube shows next to your channels' videos.
5. **Similar subject:** channels whose titles and descriptions are close to a shelf.

## 6. Requirements

### Functions

- **R1** Keep your channel list and topics. You can edit them.
- **R2** Collect new videos from every channel automatically.
- **R3** Record your watch history: from the feed itself, from full history imports,
  and later from all your devices.
- **R4** Rank by the rules in section 5.
- **R5** Open on your phone and laptop, from anywhere, for you only.
- **R6** ~~Explain the place of every video.~~ Dropped on 2026-12-08: the reasons added clutter for little gain.
- **R7** Place new channels on their best-matching shelf, or in Unsorted if unsure.

### Qualities

- New videos appear within a few hours.
- The page opens fast on a phone.
- A YouTube change breaks one part at most, never the whole feed.
- It costs nothing or close to nothing, and needs no regular upkeep.
- Your watch log belongs to you, and you can export it.

## 7. High-level design

```mermaid
flowchart LR
  subgraph Sources
    C[Your channels + topics]
    V[YouTube: new videos]
    H[Your watch signals]
  end
  C --> L[(Library)]
  V --> L
  H --> L
  L --> R[Curator: rules + history → shelves]
  R --> F[Feed: the page you open]
  F -->|your actions| H
  L -.phase 3.-> D[Discovery: nearby channels]
  D -.-> R
```

- **Library:** the one place for all data: channels, videos, your watch log, and your
  settings. All other parts read from it and write to it. Since phase 5 it is the
  extension's storage in your browser, with export and import as the backup. (Before,
  it was a Cloudflare D1 database.)
- **Curator:** turns the Library into shelves on a schedule.
- **Feed:** shows the shelves and sends your actions back.
- **Discovery** (phase 3): suggests channels near the ones you like.

Watch signals, by phase:

| Source | Covers | Phase |
|--------|--------|-------|
| Opens and actions in the feed | Only what you open from the feed | 2 |
| Google Takeout history import | All devices, years back, but by hand | 2 |
| YouTube's own history page, read in your logged-in browser | All devices, with progress for each video, almost current. Unofficial, so it can break. | 4 |

## 8. Phases

1. **Shelves.** Topics, ranking, one page in layout B, published every hour. *Done.*
2. **Everywhere and memory.** Hosted, refreshes by itself, records history, uses history
   in ranking, adds the Today shelf, places new channels by itself. *Done.*
3. **Discovery.** Nearby channels and follow suggestions. *Parked.*
4. **All-device history.** Read watch progress and subscriptions from YouTube in your
   logged-in browser. *Done, with the Firefox extension.*
5. **Everything in the extension** (agreed 2026-12-09). The feed is used only in Firefox
   on the laptop, so the extension does all the work and nothing runs elsewhere. *Done
   on 2026-12-09, as version 0.4.0 for Firefox, and 0.5.0 for Chrome.*
   1. **The extension builds the feed.** It reads the RSS feeds itself, keeps the videos
      in browser storage, ranks them with the same rules, uses your history, places new
      channels, and shows the same page inside YouTube, from a new entry in YouTube's menu.
      Your current topics, videos, and history are imported once from a data file. *Built.*
   2. **Topics editor and backups.** Move a channel to a topic; add, rename, delete, and
      order topics; change a topic's fade speed; change the feed settings; and export or
      import all data. *Built.* Stages 1 and 2 were signed together as 0.4.0.
   3. **Switch off the old setup.** *Done.* The Mac job is stopped and removed, the
      Cloudflare Worker, KV namespace, and D1 database are deleted, and the Python code is
      gone from the repo. The Library's last contents are kept in `data/` as a SQL copy.
   4. **A Chrome extension.** *Built:* the same source, with a small build step for
      Chrome's manifest (`extension/chrome.py`).
   5. **Public release** as Offscript for YouTube. *Submitted to Mozilla's add-on site and
      the Chrome Web Store on 2026-12-09; in review.*

### Keeping phase 5 portable

So that Chrome and a public release stay possible, stage 1 already:

- reads RSS and page data without DOMParser in background code (Chrome runs the
  background as a service worker, which has none);
- puts the `browser` and `chrome` differences in one small module;
- has nothing user-specific in the code: no built-in topics, channels, or names. A new user
  starts with every channel in Unsorted.

A public listing needs a review by Mozilla (listed channel) and the Chrome Web Store, a
privacy policy (it reads watch history), and Chrome's developer fee. The add-on ID
`better-youtube-sync@personal` stays the private, unlisted add-on; the public one has a
new ID, `offscript@aade.sh`, so it is a separate add-on.

## 9. Parked decisions

- **Automatic subscription sync.** The official route needs a Google Cloud project and
  sign-in. In Google's "Testing" mode, the sign-in expires every 7 days. In
  "Production" mode it lasts, but you must click through an "unverified app" warning,
  and it can still expire after about 6 months without use. Until phase 4, you add
  channels by pasting a link. Phase 4 can read your subscription list the same way it
  reads your history, with no Google Cloud setup.
- **Discovery (phase 3).** Parked on 2026-12-08. The first step, when it resumes: channels
  you watched 2 or more videos of but do not follow (8 of 25 such channels in the first
  12 days of history), placed with the same method as new subscriptions, at most 1 video
  in 5 per shelf, with a New mark and a 3-month hide. Open choices: whether a discovery
  video shows a one-line reason, and where a channel goes when its shelf match is not
  clear (skip it, Unsorted, or a separate "New channels" view). Step 2: channels your
  creators mention in their video descriptions.
- **Where the Curator runs.** Decided on 2026-12-09: in the browser extension (phase 5).
  Before that it ran on the Pi, then the Mac, and published to Cloudflare.

## 10. Decision log

| Date | Decision |
|------|----------|
| 2026-12-08 | Phone and laptop only. TV is out of scope. |
| 2026-12-08 | Discovery is at most about 1 video in 5. |
| 2026-12-08 | New channels go to their best-matching shelf, or Unsorted if unsure. |
| 2026-12-08 | "Watched" means mostly finished. Watched videos are greyed out and move to the end of the shelf. |
| 2026-12-08 | Only YouTube. |
| 2026-12-08 | A dismissed suggestion comes back after a few months (start with 3). |
| 2026-12-08 | Subscription sync is parked until phase 4. |
| 2026-12-08 | Layout B: a short Today edition first, then one list per topic. Chips on phones, a rail on laptops. |
| 2026-12-08 | No third-party services where we can avoid them. Calmer cards use YouTube's own still frames and our own capitals rule, not DeArrow. |
| 2026-12-08 | Until history exists, Today rotates its topics daily, because scores from different topics do not compare fairly. |
| 2026-12-08 | The Pi runs the job with uv's own Python and pulls from GitHub before each run. Cloudflare KV holds the page. |
| 2026-12-08 | The Pi runs every hour. No refresh button: an hour is fresh enough, and most channels post monthly or less. |
| 2026-12-08 | No per-video reason on the page (no tap-and-hold or hover reveal). It added machinery and clutter for little gain, and phones get their normal long-press menu back. |
| 2026-12-08 | Motion level "Smoother": the old view fades out in 130ms, the new one fades in and rises 8px in 260ms, thumbnails fade in, rows get a soft hover. Chosen over near-invisible motion after a side-by-side comparison. |
| 2026-12-08 | A browser extension will supply watch history and subscriptions. It syncs when you open youtube.com (at most every 30 minutes), not on a timer. It is a private development build, with no store listing. |
| 2026-12-08 | The Library is a Cloudflare D1 database behind the Worker's `/api/`, protected by one secret key. Version 1 holds watch history and subscriptions only. Topics stay in `topics.toml`, and the video cache stays on the Pi. It refuses a subscription list that would remove more than 20% of channels at once. |
| 2026-12-08 | Devices connect to the Library once, with a private link that carries the key after `#`. The page stays public; only connected devices sync "watched". Opens wait in an outbox while offline. |
| 2026-12-08 | The Firefox extension reads YouTube's own history and subscriptions pages in your signed-in browser, and parses their page data by hand (dates too, so behaviour does not depend on the browser's date parser). It sends history as progress events. It is tested as a temporary add-on first, then signed as unlisted. |
| 2026-12-08 | The hourly job moves from the Pi to the Mac, as a launchd LaunchAgent. The Pi lost power more than once, and the page is read on the laptop. While the Mac sleeps the page does not update; a missed hour runs once after it wakes. The Pi keeps its clone and settings, with its timer off. |
| 2026-12-08 | History in the ranking (phase 2, step 3). Interest: channels you watch get up to ×1.5 (a watch counts half after 60 days). Channels you follow but never watch get ×0.85, only once the history covers 90 days. Today: half its places go to the topics you watched least in the last 30 days; the rest rotate. Watched videos never take a place in Today or on a shelf; the ones that would have made a shelf are listed under "Watched". The build puts them in the page, so the public page shows what you watched. |
| 2026-12-08 | The extension is signed by Mozilla as unlisted, with `extension/sign.py` (standard library, AMO API v5), so it stays installed. As Mozilla requires for new add-ons, it declares its data collection: `browsingActivity` (watch history) and `websiteContent` (subscription list). That needs Firefox 140 or newer. |
| 2026-12-08 | The feed follows your subscription list from the Library: new subscriptions join, unsubscribed channels leave. topics.toml decides shelves; without the Library, it is the list. |
| 2026-12-08 | New channels are placed by words (TF-IDF over video titles and descriptions) plus YouTube's category, only when the best topic beats the second by a margin of 0.2; else Unsorted. Tested leave-one-out on 101 channels: the best guess was right 44% of the time, the top 3 held the right topic 69% of the time, and the 20% most confident guesses were right 19 of 20 times. Placements are kept. `ytfeed new` shows suggestions. |
| 2026-12-08 | Watch pages (for the category) are read at most 5 per run, one at a time, stopping at the first failure. Two bursts of about 100 reads each got this connection sent to YouTube's "unusual traffic" page. |
| 2026-12-09 | One long page replaces one view at a time: you can scroll through every section, and the rail or chips follow and jump. Today's picks are not repeated in their topic. Watched videos wait in a closed group per section. Chosen from prototypes A (one long page), B (previews), and C (rows). |
| 2026-12-09 | Channel logos (40 px, round) replace video thumbnails, with relaxed row spacing. Logos come from the subscriptions page through the extension (0.3.0) and the Library (`subscriptions.logo`), only from YouTube's image servers; no new requests to YouTube. |
| 2026-12-09 | Everything moves into the Firefox extension (phase 5). Gains: nothing to run or keep up (no Mac job, no Worker, KV, or D1, no Library key or Cloudflare token; only the AMO key stays, for signing); the feed is fresh when you open it (feeds are read when the data is older than an hour, and hourly while Firefox runs); watched videos update at once; the feed is private (the hosted page shows what you watched). Costs: it works only in that one Firefox; the data lives in the Firefox profile, so export and import are needed; topics move from `topics.toml` to a topics editor; every code change needs a new signed version. Category reads stay at 5 pages per run, without cookies. Stages: the extension builds the feed, then the topics editor and backups, then the old setup is switched off (with approval), then a Chrome extension. |
| 2026-12-09 | Stage 1: the ranking, history, placement, and page code is ported to JavaScript in `extension/lib/`, with the same rules. On the same data, the port gives the same 17 shelves, the same Today, the same scores, and the same placement guesses for all 102 channels as the Python code. The toolbar button opens the feed in a tab; Settings moves to its own tab. The background script is the only writer of the stored data. The Library still gets history and subscriptions while a key is set, so the old page keeps working. |
| 2026-12-09 | The feed is not Firefox's new-tab page: after a try, a separate page felt cut off from YouTube. Where it goes instead (YouTube's home page, a page inside YouTube, or a sidebar) is open. Building the feed takes under 10 ms on 1,508 videos, so any of these can show it at once. |
| 2026-12-09 | Version 0.4.0 is signed only when stages 1 and 2 are both built. |
| 2026-12-09 | Gentle feed reads: a run stops after YouTube answers "slow down" (HTTP 429 or 503) three times, and reads no watch pages; the rest wait for the next run. After a run that got no feeds, the page waits 10 minutes before it tries again. Two test runs within a few minutes (about 200 feed requests) got 503s for a while. Requests go without cookies, so the limit is on the connection, not your account. |
| 2026-12-09 | Stage 2: the topics editor works on your topics through small edits (move, rename, fade, add, delete, order) that the background applies to the stored topics one at a time. Moving a channel to Unsorted is kept as a placement, so automatic placing leaves it there. Deleting a topic moves its channels to Unsorted. Unsorted channels show their best-matching topic as a one-click suggestion, which replaces `ytfeed new`. The feed settings from `topics.toml` move to Settings, with ranges. Export and import use one JSON format, which `ytfeed export` also writes. |
| 2026-12-09 | The feed lives inside YouTube: a "Better YouTube" entry in YouTube's left menu, in the list with Home (after Subscriptions when that list has it; signed in, Subscriptions is a heading over your channels), opens it at `youtube.com/feed/better-youtube`. Chosen over replacing YouTube's home page, replacing the Subscriptions page, and a Firefox sidebar. The feed runs in a frame (an extension page that only youtube.com may show), so YouTube's styles and scripts stay apart; only the menu entry is drawn in YouTube's page, and it copies its colours from YouTube's own entries. Videos open in the same tab. |
| 2026-12-09 | Version 0.4.0 is signed (unlisted) before the old setup is removed, so the feed survives Firefox restarts. Later versions are signed only when needed; signing is otherwise parked until the Chrome version is ready. |
| 2026-12-09 | The old setup is removed (stage 3). Order: stop the Mac job; back up the Library (a SQL copy and a fresh import file, both in `data/`); sign 0.4.0; then delete the Worker, the KV namespace, and the D1 database. The Python code, `topics.toml`, and the Worker code leave the repo; git history keeps them. The extension drops its Library code, removes the old Library key from browser storage on update, and declares no data collection, because nothing leaves the browser. The "better-youtube publish" API token is revoked by hand in Cloudflare's dashboard. |
| 2026-12-09 | Stage 4, Chrome: one source folder for both browsers. `manifest.json` stays Firefox's; `extension/chrome.py` writes the Chrome copy (a module service worker, PNG icons, no Firefox settings, and unlimited storage, which only Chrome needs and which in Firefox would add a permission prompt). Messages are answered through `sendResponse`, which Chrome needs and Firefox accepts. Checked in headless Chrome 158 on a test machine: the menu entry, the feed frame, a real click on a video, and Back. Version 0.5.0; Firefox signing stays parked, and the installed 0.4.0 keeps working. |
| 2026-12-09 | Renamed to **Offscript for YouTube** (short name Offscript) for the public release: an add-on called "Better YouTube" already exists on Mozilla's site, and both stores prefer the "<Name> for YouTube" form. No extension on either store uses the name. The feed moves to `youtube.com/feed/offscript`, and backups are named `offscript-<date>.json`; older "better-youtube" data files still import. The repo name and the Firefox add-on ID are unchanged for now. |
| 2026-12-09 | Public release choices: MIT license; the privacy policy is `PRIVACY.md` in the repo, linked from both stores; the public Firefox add-on gets a new ID, `offscript@aade.sh` (the private `better-youtube-sync@personal` add-on stays unlisted, and the owner moves to the public one with Export and Import). |
| 2026-12-09 | Store listings: one description and one set of screenshots for both stores, made from a demo feed of public channels the owner does not follow (not the owner's own feed). Mozilla: `extension/release.py` submits the listed add-on with its listing, privacy policy, and screenshots (categories Photos, Music & Videos and Feeds, News & Blogging; MIT). Chrome: uploaded by hand; its privacy form declares web history and website content, because Chrome counts data an extension handles even when it stays on the device. |
| 2026-12-09 | Version 0.5.0 submitted for review to both stores: Mozilla (listed add-on `offscript@aade.sh`, page `addons.mozilla.org/firefox/addon/offscript-for-youtube/`) and the Chrome Web Store (uploaded by hand). After approval, the owner moves from the private "Better YouTube" add-on with Export and Import, then removes it. |
| 2026-12-09 | Layout options, for people who expect YouTube's look. Two settings that do not depend on each other: **Layout** (Shelves, Grid, List) sets how a section's videos are arranged, and **Thumbnails** (Original, Still frame, Off) sets the picture of each video. "Compact" from the prototype is the List with thumbnails, not a layout of its own. New users get Shelves with original thumbnails; Still frame (`hq2.jpg`, a picture from the video) is offered as the calm choice, and Off with cards gives text cards with the channel logo. Cards show views and age, like YouTube's. With cards, watched videos end their section, greyed, with YouTube's red bar; the List keeps its closed "Watched" group. Pictures are `hqdefault.jpg` and `hq2.jpg` from `i.ytimg.com` (480 × 360, cropped to 16:9). Chosen from an interactive prototype on the demo feed. |
| 2026-12-09 | Topics and Settings in the feed's bar are line icons (a tag and a gear, drawn for Offscript, in `extension/lib/icons.js`), with their names as tooltips and for screen readers. The two icons sit 12 px apart and 26 px from the text before them, so they read as a pair. The Topics page uses the same gear. Motion follows the feed's rules: a soft round spot fades in on hover (150 ms) and a press shrinks the icon to 92% (160 ms), both ease-out. |
