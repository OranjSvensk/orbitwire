# Orbitwire

Orbitwire is a daily news and markets page you can make your own. One page, four tabs:

- **News**: today's briefing (a headline for the day and a few short points for each region, each with its sources), a 3D globe you can spin with a pin for every story and a time slider to look back over the last seven days, a local map for your area with the weather for each town, a road conditions link and the latest weekend event guides, "Same story, different lens" (how outlets in different regions headlined the day's biggest story, side by side), and story cards you can open to read more and see the sources. The **Plain words** switch on the briefing rewrites it in simpler words and lets you tap harder terms like "tariff" to see what they mean. **Listen** reads the headline and the top story in each region aloud (about two minutes), or every point, using the voice built into your browser or phone, so nothing is sent anywhere.
- **Markets**: a markets brief, a scrolling ticker of major market symbols, a big chart you can drag across to read prices, today's moves, and cards with mini charts that draw themselves as you scroll. Cards link to headlines that mention the company and say why it moved. A daily "Worth a closer look" list and a tracker follow picks over time. Tap a symbol's "?" or an underlined word like "today" or "Since then" for a one-line explanation, and a word list at the bottom explains the rest.
- **Conflicts**: the world's major wars, each with a zoomable map, a short overview, key figures and dated updates. Every claim names who made it, and each side's account is shown next to the others and next to independent trackers. Conflict zones also get red pins on the News globe.
- **Archive**: every past day's briefing, markets brief and picks, and the Saturday weekly report.

It's a plain static site: HTML, CSS and JavaScript with no build step and no framework. The page reads a few JSON files in this repo, so anything that can write those files (a script, a GitHub Action, an AI assistant) can keep it up to date.

> Orbitwire is for learning and staying informed. It's not investment advice and never tells anyone to buy or sell anything.

## Status

- **Page**: done. Both tabs, the settings file and the data files.
- **Live layer**: done. A GitHub Action refreshes headlines from RSS feeds and stock prices from Finnhub about every 30 minutes. No AI needed. See [Live updates](#live-updates).
- **Globe, charts and ticker**: done. A WebGL globe (three.js) with story pins, charts that draw as you scroll, and a market ticker.
- **AI pass**: done. A daily run writes the briefing, the markets brief, "why it moved" notes and the "Worth a closer look" picks, keeps a dated archive, and writes a weekly report on Saturdays. See [The AI pass](#the-ai-pass).

## Run it on your computer

The page loads its data with `fetch`, which browsers block for files opened straight from disk. Start a tiny local server from the repo folder instead:

```bash
# Python is the easiest if you have it
python -m http.server 8000

# or, with Node.js
npx serve .
```

Then open http://localhost:8000 in your browser.

## Make it your own (fork it)

The [setup guide](https://oranjsvensk.github.io/orbitwire/setup.html) (`setup.html`) walks through every account and key step by step: GitHub Pages, the Finnhub key for prices, a COtrip key for Colorado road data, the MCP server, and your own region.

1. Fork this repo.
2. Edit `settings.json`:
   - `region`: the name of your area and the point the globe starts on.
   - `local_places`: the towns for your local map, with latitude and longitude. The local strip shows the weather for each one.
   - `local`: the road links and the weekend-events feeds for the local strip under the local map.
   - `news.categories`: the sections your stories are grouped into, in order, and the news feeds for each one (see below).
   - `markets.ticker`: the symbols in the ticker, the big chart and the cards (see below).
   - `site.timezone`: your time zone, like `America/Denver` or `Europe/London`.
3. Turn on GitHub Pages (below).
4. Set up live updates (below). Until the first update runs, the files in `data/` hold sample data marked `"sample": true`. Their shapes are described in [docs/data-format.md](docs/data-format.md).

### Pick your ticker symbols

`markets.ticker` lists every symbol the page shows, in order:

```json
{ "symbol": "NVDA", "name": "NVIDIA", "group": "Big companies", "news_words": ["Nvidia", "NVIDIA"] }
```

- `symbol`: the ticker symbol Finnhub uses.
- `name`: the full name shown on the card.
- `group`: the heading the card sits under on the Markets tab.
- `about`: optional, a short line saying what the symbol tracks. Handy for funds, like `"Tracks the S&P 500"`.
- `help`: optional, your own one-line explanation for the symbol's "?" button. Without it, funds get one from `about` and companies one from their name.
- `news_words`: optional, words that mark a headline as being about this company. Matching headlines get an "In the news" link on the card. Only sections listed in `markets.news_categories` are checked.

Finnhub's free plan has no quotes for indexes like the S&P 500 itself, so the list uses funds that track them (SPY, QQQ, DIA, IWM). The free plan allows about 60 calls a minute and the live layer makes one call per symbol, a second apart, so keep the list under about 50.

## Put it online with GitHub Pages

1. In your repo, open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Pick the `main` branch and the `/ (root)` folder, then **Save**.
4. After a minute or two the site is live at `https://<your-username>.github.io/orbitwire/`.

The empty `.nojekyll` file tells GitHub Pages to serve the files as they are, without running them through Jekyll.

## Install it as an app

Orbitwire can sit on your home screen and open full screen like an app. On Android in Chrome, tap **Install** at the top of the page (or the menu, then **Add to Home screen**). On an iPhone in Safari, tap **Share**, then **Add to Home Screen**.

Once you've opened it, it also works with no connection: you see the last news and prices you loaded, with "Offline" next to the update time.

## Live updates

The workflow in `.github/workflows/live-update.yml` runs `scripts/update_live.py` at minutes 7 and 37 of every hour. The script:

1. Reads every news feed in `settings.json`, keeps the newest few stories in each section, drops repeats, and gives each story a pin on the globe when its headline names a place it knows (`scripts/places.json`). It also keeps `data/news-week.json`, the last seven days of located stories and conflict updates, for the globe's time slider.
2. Writes `data/local.json` for the local strip: the National Weather Service forecast and alerts for each town in `local_places` (free, no key), and this week's "things to do this weekend" articles from the feeds in `local.events`.
3. Gets the latest price for each symbol in `markets.ticker` from [Finnhub](https://finnhub.io). Finnhub's free plan has no past prices, so each run adds its price to the stock's stored history, and the mini chart grows from there. Nothing is added while the market is closed.
4. Commits the files in `data/` to `main`, but only when something in them changed.

It uses only Python's standard library, so there's nothing to install. GitHub sometimes runs scheduled jobs late, or skips them, when it's busy. So the MCP server on Cloudflare also starts the workflow every 30 minutes when GitHub hasn't (see [The live update timer](docs/ai-access.md#the-live-update-timer)). Expect "about every 30 minutes", not exactly.

To run an update right now, open the **Actions** tab, pick **Live update**, then **Run workflow**.

### Get a Finnhub key for stock prices

Headlines work without this. Prices need a free key:

1. Sign up for a free account at [finnhub.io](https://finnhub.io/register).
2. Copy your API key from the Finnhub dashboard.
3. In your GitHub repo, open **Settings → Secrets and variables → Actions**.
4. Choose **New repository secret**, name it `FINNHUB_API_KEY`, paste the key as the value, and save.
5. Run the **Live update** workflow from the Actions tab to fill in prices right away.

A secret stays hidden: it isn't in the code, it doesn't show in the Action's logs, and people who fork your repo don't get it. Each fork uses its own key.

### Pick your news feeds

Each section in `news.categories` has a list of RSS or Atom feeds:

```json
{
  "id": "local",
  "label": "Loveland and Fort Collins",
  "max_age_hours": 120,
  "location": { "name": "Loveland", "lat": 40.3978, "lon": -105.075 },
  "feeds": [
    { "name": "North Forty News", "url": "https://northfortynews.com/feed/" }
  ]
}
```

- `feeds`: the feeds to read. `name` is the source shown on each card. Most news sites have a feed; try adding `/feed/` or `/rss` to the site's address, or search for the site's name with "RSS".
  Some sites turn away automated readers like this one. If a feed shows `couldn't read (HTTP Error 403: Forbidden)` in the Action's log, that site is saying no, so swap in another source.
- `max_age_hours`: skip stories older than this. Local news moves slower, so give it more time. Leave it out to use `news.max_age_hours`.
- `location`: where a story's pin goes when its headline doesn't name a place. Use `null` for no pin.
- `news.stories_per_category`: how many stories each section keeps. A section can set its own `stories_per_category` to keep more or fewer.
- `tab`: set `"tab": "tech"` to show a section on the Tech tab instead of the News tab. The main site's `tech` section does this. Leave it out for the News tab.
- `news.skip_words`: headlines with any of these words are left out, which keeps ads and betting promos off the page.
- `news.topics`: the topic chips above the stories, each grouping a few sections by their `id`, like `{ "id": "world", "label": "World", "categories": ["europe", "africa"] }`. Leave it out to get one chip per section.

To pin stories from your own area, add your towns to `local_places`, or add places to `scripts/places.json`.

### Run it on your computer

```bash
python scripts/update_live.py
# with prices:
FINNHUB_API_KEY=your_key python scripts/update_live.py
```

On Windows PowerShell, set the key first with `$env:FINNHUB_API_KEY = "your_key"`.

## For AI agents and scripts

Everything the page shows can be read straight from the site, with no key or account:

- [llms.txt](llms.txt) is a short guide for AI agents: what Orbitwire is, every data file with its live address, how often each one changes, and the rules for using it (keep sources and who-said-what, no investment advice).
- [schemas/](schemas/) holds a JSON Schema for each data file. `python3 scripts/check_schemas.py` checks the files against them (it needs `pip install jsonschema`).
- [The inbox](docs/ai-access.md#the-inbox): an agent, script or person with write access can push one JSON file to `data/inbox/` to add a story, a conflict update or a note. The **Inbox** Action checks the file (schema, real sources, several sides for conflicts, no investment advice) and merges it into the site's data, or moves it to `data/inbox/rejected/` with the reasons.
- [The MCP server](docs/ai-access.md#the-mcp-server) in `mcp-server/` gives AI apps like Claude ready-made tools: read today's news, markets and conflicts, and send items to the inbox (with a key). It runs on Cloudflare Workers' free plan.

## How the code is laid out

```
index.html          the page itself
css/styles.css      all styles; colors are variables at the top (light and dark)
js/app.js           starting point: loads the data and builds both tabs
js/refresh.js       checks for new data while the page is open and shows the "new stories" notice
js/phone-layout.js  puts the globe above the briefing on phones
js/tabs.js          News / Markets tabs (keyboard friendly, remembers the tab in the URL)
js/theme.js         dark mode switch, saved between visits
js/motion.js        "Calm motion" switch; also follows the device's reduce motion setting
js/news.js          story cards and map pins
js/story-filter.js  search box and topic chips on the News tab
js/seen.js          "New" marks on stories you haven't seen, saved on your device only
js/globe.js         the globe: picks the 3D one or the flat fallback, pins and place list
js/globe-3d.js      the 3D globe drawn with three.js (WebGL)
js/timeline.js      the time slider under the globe: the last seven days
js/market-links.js  market moves under the globe, with a line to the story that likely moved each
js/land.js          reads the land dots the globe draws
js/ticker.js        the scrolling market ticker
js/local-map.js     the drawn local map (the satellite view's fallback)
js/local-satellite.js  the satellite view beside the globe (Leaflet + USGS imagery)
js/local-strip.js   weather, road links and weekend events under the local map
js/markets.js       Markets tab: big chart, today's moves and cards
js/market-help.js   plain-English help for market words and symbols, and the word list
js/ai.js            the AI pass's parts: briefing, markets brief, picks and tracker
js/lens.js          "Same story, different lens": one story's headlines from several regions
js/plain.js         the "Plain words" switch: simpler briefing and tappable word meanings
js/listen.js        Listen mode: reads the briefing aloud with the browser's own voice
js/archive.js       Archive tab: past days and weekly reports
js/conflicts.js     Conflicts tab: overview, figures, updates and sources
js/conflict-map.js  the zoomable map for one conflict
css/conflicts.css   styles for the Conflicts tab
js/charts.js        the charts, all drawn as they scroll into view
js/dom.js           small helpers for building HTML and SVG safely
js/format.js        dates, prices and percentages
js/data.js          loading the JSON files
js/install.js       installing as an app, the offline note and the service worker
sw.js               service worker: saves what you load so the site opens offline
manifest.webmanifest   the app's name, colors and icons (assets/icons/)
settings.json       your region, places, news feeds and ticker symbols
assets/land-dots.json    where land is, as a dot pattern for the globe
assets/vendor/three/     three.js, kept in the repo so there's no build step
assets/vendor/leaflet/   Leaflet, the small map library for the satellite view
assets/earth/            NASA Earth pictures for the globe (day and city lights)
assets/borders.json      country borders and names for the globe
data/               the data files the page reads
docs/               the data format and the AI pass's daily instructions
scripts/update_live.py   the live layer: headlines and prices, no AI
scripts/places.json      places the live layer can pin on the globe
scripts/ai_pass.py       bookkeeping for the AI pass: context, checks, archive, picks log
scripts/make-land-dots.mjs   rebuilds assets/land-dots.json from map data
scripts/make-borders.mjs     rebuilds assets/borders.json from map data
scripts/make-conflict-basemaps.mjs   makes the country outlines for each conflict map
scripts/check_conflicts.py   checks the conflict files before a commit
scripts/check_schemas.py     checks the data files against schemas/
scripts/process_inbox.py     checks the files in data/inbox/ and merges the ones that pass
js/contributed.js   adds stories from the inbox to the News tab
.github/workflows/inbox.yml   runs the inbox check on every push that adds a file to data/inbox/
mcp-server/         the MCP server for AI apps (Cloudflare Workers)
schemas/            a JSON Schema for each data file
llms.txt            a guide to the data for AI agents
.github/workflows/live-update.yml   runs the live layer every 30 minutes
```

## The AI pass

Once a day (8:45 AM in Orbitwire's home time zone), an AI assistant reads the day's headlines and prices, does a little reading of its own, and writes `data/ai/today.json`: a headline for the day, a few points per region with sources, a markets brief, "why it moved" notes and two to four picks worth reading about. On Saturdays it also writes a weekly report. `scripts/ai_pass.py` does the bookkeeping around that writing (checking the file, filling in prices, archiving the day and logging the picks), and the page reads the results.

The AI pass never writes the live layer's files, and the live layer never writes the AI pass's, so they can't overwrite each other.

The full instructions the daily run follows are in [docs/ai-pass-prompt.md](docs/ai-pass-prompt.md). Any assistant that can read the web and push to the repo can follow them, or you can write the files yourself. A fork with no AI pass still works: the AI parts show a short note instead.

Picks are things worth reading about, with their reasons and sources. They're never buy or sell calls.

## The globe

The News tab draws a 3D globe with [three.js](https://threejs.org) when the browser supports WebGL. Drag sideways to spin it (a flick keeps it turning), and scroll up and down past it as usual. Tap a pin to open its story, or a place with several stories to pick one; hover a pin with a mouse to see its headline. Without WebGL, the page draws a flat SVG globe instead. Add `?globe=flat` to the address to see that version.

Zoom with the **+** and **−** buttons, a pinch, the scroll wheel, or a double tap on the spot you want. The round button goes back to the whole globe. Zoomed in, place names show next to the pins and country names fill in as you go closer, with country borders drawn on top. With the globe focused, the arrow keys spin it and + and − zoom.

The button in the globe's corner switches its look, and the page remembers your pick:

- **Day & night**: NASA's Blue Marble picture of the Earth, lit by where the Sun really is right now, with NASA's city lights on the night side.
- **Daylight**: the same picture, lit evenly all over.
- **Dots**: the original dotted globe in the page's own colors. It downloads no pictures, so phones with Data Saver on start here.

Phones and smaller screens get the 2048-pixel Earth pictures (about 480 KB for both). On a big screen, the sharper 4096-pixel pair (about 1.6 MB) only downloads once you zoom in.

## The satellite view

Beside the globe, the local card shows satellite pictures of your area from [USGS The National Map](https://www.usgs.gov/programs/national-geospatial-program/national-map), drawn with [Leaflet](https://leafletjs.com), with a pin for each local story (tap one to open it). Zoom with the buttons, the scroll wheel or a pinch; on phones, two fingers move the map so one finger still scrolls the page. **Roads & names** switches to the same pictures with roads and town names drawn on, and back.

USGS imagery is made by the US government, so it's public domain: free for any site, no account or key, with the credit shown on the map. It only covers the United States. If USGS doesn't answer, the map tries [EOX's Sentinel-2 cloudless](https://s2maps.eu) pictures of 2016 next (worldwide, coarser, free with credit under CC BY 4.0). Forks for other places can point `local.satellite` in `settings.json` at other tiles (see the top of `js/local-satellite.js`), or set it to `false` to keep the drawn map. If the pictures don't load, the drawn map comes back on its own.

Under the globe, the time slider steps back through the last seven days. On a past day the globe shows that day's stories (tap one to open the outlet's page) and lights up the conflicts that had an update that day. **Play the week** steps through the days on its own, and hides when Calm motion is on.

When the daily AI pass finds a report that ties a ticker stock's move to a story, **Market moves on the globe** shows a chip for that stock. Tap it and the globe turns to the story and draws a line from the stock to its pin. It always says "likely": markets move for many reasons at once, and this is for learning, not advice.

three.js (MIT license) is copied into `assets/vendor/three/` so the site works without a build step or an outside CDN. The globe only loads it when WebGL is there.

## Conflicts

The Conflicts tab reads `data/conflicts/`: a list in `index.json` and one file per conflict. Reporting on wars is often one-sided, so every claim says who made it, the sides' accounts sit next to each other, and each source is labelled with where it comes from (a side's own outlet, an independent tracker, an international agency). Shaded areas on the maps are rough outlines for orientation, not exact front lines. The file format, and the steps the daily AI pass follows to add updates, are in [docs/conflicts.md](docs/conflicts.md). Country outlines come from [Natural Earth](https://www.naturalearthdata.com/) (public domain).

## Colors

Orbitwire uses the OranjWorks palette:

| Color | Hex |
| --- | --- |
| Signature Orange | `#F58220` |
| Carbon | `#171717` |
| Porcelain | `#F5F5F5` |

## License

Orbitwire is licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Ryan Ven (OranjSvensk https://github.com/OranjSvensk).

Bundled third-party pieces keep their own licenses: three.js is MIT (see `assets/vendor/three/LICENSE`), and the globe's land dots and the conflict maps' country outlines come from Natural Earth (public domain). Headlines, prices and other content in `data/` belong to the outlets and services named with them. [NOTICE](NOTICE) lists all of this.
