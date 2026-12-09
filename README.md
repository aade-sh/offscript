# Offscript for YouTube

**Your YouTube subscriptions in one calm feed, sorted into your own topics.**

Offscript adds a page to YouTube that shows only the channels you follow, in sections you
choose, such as "Science", "Cooking", or "History". It does not push the newest or loudest
videos to the top, and what you watched does not narrow what you see. Everything stays in
your browser.

![The Offscript feed inside YouTube: today's picks, then a row of videos for each topic](docs/images/feed.jpg)

## Install

- **Firefox:** [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/offscript-for-youtube/) (in review)
- **Chrome:** Chrome Web Store (in review)

It needs Firefox 140 or Chrome 120, or newer.

## Get started

1. Open [youtube.com](https://www.youtube.com) while you are signed in. Offscript reads the
   channels you follow from your subscriptions page.
2. Click **Offscript** in YouTube's left menu, or the Offscript button in your browser's
   toolbar.
3. Click the tag icon at the top right to open **Topics**. Make a few topics and move your
   channels into them.

All channels start in **Unsorted**. When a channel clearly fits one of your topics,
Offscript suggests it, and one click moves the channel there. New channels you follow later
are placed for you when the match is clear.

<img src="docs/images/topics.jpg" width="60%" alt="The Topics page: your topics in order, each with its channels and fade speed">

## What you get

- **Your own topics.** Each topic is a section of the feed, in your order. The chips at the
  top jump between them.
- **Today.** A short daily mix at the top: one fresh pick from each of up to 8 topics, with
  more room for the topics you have not watched lately.
- **Fair to quiet channels.** A channel that posts every day cannot push out one that
  posts once a month. Each topic has its own fade speed: news can fade in days, and good
  essays can stay for weeks.
- **Watched videos step aside.** Videos you finish, on any device, leave their section, so
  the feed shows what is left to watch.
- **YouTube's look.** Rows that scroll sideways, a grid, or a compact list. It follows
  YouTube's light or dark theme.
- **Calmer, if you like.** Replace clickbait thumbnails with a still frame from the video,
  or turn pictures off. SHOUTING titles become normal words.

<p>
  <img src="docs/images/list.jpg" width="49%" alt="The List layout with thumbnails off: one video per line, with the channel's logo">
  <img src="docs/images/dark-still-frames.jpg" width="49%" alt="The feed in YouTube's dark theme, as a grid, with still frames from the videos">
</p>

*Left: the List layout with thumbnails off. Right: YouTube's dark theme, the Grid layout,
and still frames in place of thumbnails.*

## Settings

Click the gear icon at the top right of the feed.

| Setting | What it does |
|---|---|
| Layout | **Shelves** (rows that scroll sideways), **Grid**, or **List** |
| Thumbnails | **Original**, **Still frame** (a picture from the video itself), or **Off** |
| Videos in each section | 12 by default |
| Most videos from one channel in a section | 2 by default |
| Top up a quiet section | Fills a quiet section with good older videos, up to 6 by default |
| Picks in Today | 8 by default; 0 turns Today off |
| Fade speed of new topics | 14 days by default; change it for each topic in Topics |
| Calm SHOUTING titles | On by default |
| Include Shorts | Off by default |

Settings also has **Update now** (read the channels' feeds now), **Sync now** (read your
subscriptions and history now), and **Export data** and **Import data**.

## Privacy

- Everything stays in your browser. There is no server, no account, and no analytics.
- Offscript reads your subscriptions and watch history from your own YouTube pages, and
  the public feeds of the channels you follow.
- The only requests go to YouTube.

Read the full [privacy policy](PRIVACY.md).

## Back up, or move to another browser

Your data lives only in this browser. To keep a copy, or to move to another browser or
computer, use **Export data** in Settings, then **Import data** on the other side. The file
holds your watch history, so keep it private.

## Questions and bugs

Open an issue: https://github.com/aade-sh/offscript/issues

## For developers

How Offscript works, and how to build, test, and release it:
[docs/technical.md](docs/technical.md). The decisions behind it: [docs/design.md](docs/design.md).

## License

MIT; see [LICENSE](LICENSE). Offscript is not affiliated with or endorsed by YouTube or
Google.
