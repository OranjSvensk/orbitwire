# Orbitwire

Orbitwire is a daily news and markets page you can make your own. One page, two tabs:

- **News**: a spinnable globe with a pin for every story, a local map for your area, and story cards you can open to read more and see the sources.
- **Markets**: cards for the stocks on your watchlist with mini charts that draw themselves as you scroll, a short note on why each one moved, a daily "Worth a closer look" list, and a tracker that follows those picks over time.

It's a plain static site: HTML, CSS and JavaScript with no build step and no framework. The page reads a few JSON files in this repo, so anything that can write those files (a script, a GitHub Action, an AI assistant) can keep it up to date.

> Orbitwire is for learning and staying informed. It's not investment advice and never tells anyone to buy or sell anything.

## Status

This is the first layer: the page, the settings file and sample data. Coming next:

1. **Live layer**: a GitHub Action that refreshes headlines (RSS) and stock prices (a free market data API) about every 30 minutes. No AI needed.
2. **AI pass**: a daily run that adds summaries, "why it moved" notes and the "Worth a closer look" picks.
3. **Real 3D globe** with land and textures, a daily archive and a Saturday weekly report.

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

1. Fork this repo.
2. Edit `settings.json`:
   - `region`: the name of your area and the point the globe starts on.
   - `local_places`: the towns for your local map, with latitude and longitude.
   - `news.categories`: the sections your stories are grouped into, in order.
   - `markets.watchlist`: the stock symbols you want cards for.
   - `site.timezone`: your time zone, like `America/Denver` or `Europe/London`.
3. Turn on GitHub Pages (below).

The files in `data/` hold sample data marked `"sample": true` until the live layer replaces them. Their shapes are described in [docs/data-format.md](docs/data-format.md).

## Put it online with GitHub Pages

1. In your repo, open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Pick the `main` branch and the `/ (root)` folder, then **Save**.
4. After a minute or two the site is live at `https://<your-username>.github.io/orbitwire/`.

The empty `.nojekyll` file tells GitHub Pages to serve the files as they are, without running them through Jekyll.

## How the code is laid out

```
index.html          the page itself
css/styles.css      all styles; colors are variables at the top (light and dark)
js/app.js           starting point: loads the data and builds both tabs
js/tabs.js          News / Markets tabs (keyboard friendly, remembers the tab in the URL)
js/theme.js         dark mode switch, saved between visits
js/news.js          story cards and map pins
js/globe.js         the globe (a light SVG stand-in for the 3D globe to come)
js/local-map.js     the local map beside the globe
js/markets.js       stock cards, picks and the picks tracker
js/charts.js        mini charts that draw on scroll
js/dom.js           small helpers for building HTML and SVG safely
js/format.js        dates, prices and percentages
js/data.js          loading the JSON files
settings.json       your region, places and watchlist
data/               the data files the page reads
docs/               notes on the data format
```

## Colors

Orbitwire uses the OranjWorks palette:

| Color | Hex |
| --- | --- |
| Signature Orange | `#F58220` |
| Carbon | `#171717` |
| Porcelain | `#F5F5F5` |
