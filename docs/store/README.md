# Store listings

Everything the two stores need, in one place. The description (`description.txt`) and
the screenshots are the same for both.

| File | Use |
|---|---|
| `description.txt` | The long description, both stores |
| `listing.json` | Mozilla's listing: summary, categories, license, links, captions; read by `extension/release.py` |
| `screenshot-1-feed.png` … `screenshot-4-dark.png` | Screenshots, 1280×800, from a demo feed of public channels |
| `promo-tile-440x280.png` | Chrome's small promo tile (`promo-tile.svg` is its source; see below) |
| `../../PRIVACY.md` | The privacy policy, linked from both stores |

The short description is the manifest's `description` (130 characters; Chrome allows 132).

## Firefox (addons.mozilla.org)

```fish
python3 extension/release.py            # shows what it would send; sends nothing
python3 extension/release.py --submit   # uploads and submits for Mozilla's review
```

The first submission creates the public add-on `offscript@aade.sh` with the listing, the
privacy policy, and the screenshots. Later ones add a version with the release notes from
`listing.json`. Mozilla reviews each public version; you get an email when it is done.

## Chrome (Chrome Web Store)

Build the zip, then upload it at https://chrome.google.com/webstore/devconsole → **New
item**:

```fish
python3 extension/chrome.py   # out/offscript-for-youtube-chrome-<version>.zip
```

### Store listing tab

- **Description:** paste `description.txt`.
- **Category:** Lifestyle → Entertainment.
- **Language:** English.
- **Store icon:** `extension/icons/icon-128.png`.
- **Screenshots:** the four `screenshot-*.png` files, in order.
- **Small promo tile:** `promo-tile-440x280.png`.
- **Official URL:** none. **Homepage URL:** https://github.com/aade-sh/offscript
- **Support URL:** https://github.com/aade-sh/offscript/issues
- **Mature content:** no.

### Privacy tab

**Single purpose:**
> Offscript shows the YouTube channels a user follows as one feed, sorted into topics the
> user chooses, on a page inside YouTube.

**Permission justifications:**
- **storage:** Keeps the user's topics, settings, the recent videos of the channels they
  follow, and their YouTube watch history on the device, so the feed is built without any
  server.
- **unlimitedStorage:** The saved videos and the watch history grow over time and can pass
  Chrome's 10 MB limit for extension storage.
- **alarms:** Reads the followed channels' public RSS feeds about once an hour, so new
  videos appear without the user doing anything.
- **Host permission (https://www.youtube.com/*):** Adds the Offscript entry to YouTube's
  menu and shows the feed inside YouTube; reads the user's own subscriptions and watch
  history pages; reads the public RSS feeds of the channels they follow.

**Remote code:** No, I am not using remote code. (All code is in the package.)

**Data usage:** Chrome asks for data the extension handles even when it never leaves the
device, so check:
- **Web history:** the user's YouTube watch history, read from their history page, and
  the videos they open from the feed.
- **Website content:** the user's subscription list, read from their subscriptions page.

Then check all three statements: the data is not sold or transferred to third parties, not
used for purposes unrelated to the single purpose, and not used for creditworthiness or
lending.

**Privacy policy URL:** https://github.com/aade-sh/offscript/blob/main/PRIVACY.md

### Distribution tab

- **Visibility:** Public. **Regions:** all.

## Making the images again

Screenshots: load `data/demo-data.json` (public channels; not in git) into a test copy of
the extension, open `youtube.com/feed/offscript` at 1280×800, and capture. The promo tile:

```fish
cd docs/store
magick -font /System/Library/Fonts/HelveticaNeue.ttc -density 144 -background none promo-tile.svg -resize 440x280 -density 72 -font "/System/Library/Fonts/Supplemental/Arial Bold.ttf" -pointsize 44 -fill white -annotate +182+132 Offscript -depth 8 -strip promo-tile-440x280.png
```
