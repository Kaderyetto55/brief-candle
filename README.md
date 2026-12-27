# Brief Candle

**Your time is burning. Spend it well.**

A Chrome extension that turns your daily social media allowance into a candle. It melts only while you are really scrolling, it asks how long you're staying before a feed opens, and it shows what the habit costs in years of waking life.

[![Add Brief Candle to Chrome](docs/install-button.svg)](https://chromewebstore.google.com/detail/brief-candle/feciilimojmlojfgabejikohpgfilggc)

![Brief Candle's pause screens and dashboard, with sample data](docs/preview.png)

## The name

> Out, out, brief candle! Life's but a walking shadow.
>
> *Macbeth*, Act 5, Scene 5

People once told time by marks on a burning candle. This one burns only while you scroll.

## Install

**[Install Brief Candle from the Chrome Web Store](https://chromewebstore.google.com/detail/brief-candle/feciilimojmlojfgabejikohpgfilggc)**, then set your minutes on the page that opens. It's free and needs no account.

### Run it from the code

For making your own changes. Remove the store version first, or you'll get two pause screens.

1. Download this repository (Code, then Download ZIP) and unzip it, or clone it. Keep the folder somewhere permanent, because Chrome runs it from there.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.
4. Set your minutes and birth date on the page that opens.

After you edit the code, click the reload arrow on the extension's card, then refresh your tabs.

## Files

| File | What it does |
| --- | --- |
| `manifest.json` | Name, permissions and the list of sites |
| `lib.js` | Shared rules and arithmetic, and the candle drawing |
| `content.js` | On each site: counts time, shows the small candle and the pause screen |
| `background.js` | Saves time, closes tabs, updates the toolbar badge |
| `popup.*` | Toolbar popup |
| `dashboard.*`, `ui.css` | Your week, the life grid and settings |
| `docs/` | Images for this page |
| `test/` | Logic tests: `node --test` |

## How it counts

- A second counts when the tab is visible, the window is in front, and you moved, typed or scrolled in the last minute or a video is playing. A video with sound in a second window counts too.
- Two windows at once never count double.
- The day turns over at 4 am, so scrolling past midnight doesn't get a fresh candle.
- A visit ends after 15 minutes away. The next one asks again.
- Direct messages don't count unless you change that in Settings.
- Life cost = average seconds a day x days left / 16 waking hours. The average uses up to 7 finished days.
- Scroll distance assumes 96 pixels to the inch, so it is approximate.

## Privacy

There is no server, account, analytics or network request. History sits in `chrome.storage.local`, and you can download or erase it from Settings. Brief Candle can only run on the listed sites. Any other site needs your permission in Chrome first. Read the full [privacy policy](PRIVACY.md).

## Easy things to change

- Defaults, relight time and visit gap: top of `lib.js`
- Time choices (5, 10, 20 minutes): `choices` in `content.js`
- Colours: `:root` in `ui.css` (dashboard, popup), `CANDLE_CSS` in `lib.js` (the candle), `CSS_TEXT` in `content.js` (small candle, pause screen), and the life grid in `dashboard.js`
- A new built-in site: add it to `SITES` in `lib.js` and to `host_permissions` and `content_scripts` in `manifest.json`

## Publishing an update

Raise `version` in `manifest.json`, zip the *contents* of the folder (leave out `docs`, `test` and `.git`) so that `manifest.json` is at the top level, and upload it in the Chrome Web Store developer dashboard.

## License

MIT, © 2026 Abdoul Kader Camara. See `LICENSE`.

The fonts, Hepta Slab and Instrument Sans, have their own license: the SIL Open Font License (`fonts/LICENSE.txt`).
