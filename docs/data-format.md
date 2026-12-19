# Data format

The page is built from `settings.json` and the files in `data/`. The page only reads them. Two things write them, and each has its own files so they never overwrite each other:

- the **live layer** (`scripts/update_live.py`, run by a GitHub Action) writes `data/news.json` and `data/markets.json`;
- the **AI pass** (a daily run by an AI assistant, see [ai-pass-prompt.md](ai-pass-prompt.md)) writes everything in `data/ai/` and `data/archive/`, with help from `scripts/ai_pass.py`.

The Conflicts tab reads `data/conflicts/`, which the AI pass also updates. Its format and update rules are in [conflicts.md](conflicts.md).

Any file can be missing: the page shows an empty state instead of breaking.

Times are ISO 8601 in UTC, like `2026-12-17T15:00:00Z`. Dates are `YYYY-MM-DD`.

Set `"sample": true` on a file to show the "sample data" banner. Real data leaves it out or sets it to `false`.

## data/news.json

| Field | Type | Written by | Notes |
| --- | --- | --- | --- |
| `updated_at` | time | live layer | When headlines were last refreshed. |
| `ai_updated_at` | time or `null` | older | Kept for older forks. The AI pass now writes `data/ai/today.json`. |
| `summary` | text | older | Same. |
| `stories` | list | live layer | See below. |

Each story:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | text | Unique and stable, used for links and map pins. |
| `category` | text | One of the `id`s in `settings.json` → `news.categories`. Unknown ones go under "More stories". |
| `title` | text | |
| `summary` | text | Shown on the closed card. |
| `details` | text or `null` | Shown when the card is opened. |
| `location` | `{ name, lat, lon }` or `null` | Adds a pin on the globe. `local` and `metro` stories also get a pin on the local map. |
| `published_at` | time | |
| `sources` | list of `{ name, url }` | `url` can be `null`. |
| `ai_written` | `true` or missing | Older: marks a summary written by AI, which the live layer then keeps. `details` is always kept. |

The live layer makes each story's `id` from its link (`rss-` and 12 letters and numbers), so the same story keeps the same `id` from run to run.

## data/news-week.json

Written by the live layer. The time slider under the globe reads it to show one of the last seven days. Each run adds the located stories its feeds carry now and keeps what earlier runs saw, so the week fills in as it goes. Days are counted in `site.timezone`.

```json
{
  "updated_at": "2026-12-17T19:37:00Z",
  "timezone": "America/Denver",
  "days": [
    {
      "date": "2026-12-17",
      "stories": [
        {
          "id": "rss-3f2a9c1b7d00",
          "category": "europe",
          "title": "Talks resume in Kyiv",
          "place": "Kyiv",
          "lat": 50.45,
          "lon": 30.52,
          "published_at": "2026-12-17T14:05:00Z",
          "url": "https://example.com/story",
          "source": "BBC World"
        }
      ]
    }
  ],
  "conflicts": [
    { "conflict": "ukraine", "date": "2026-12-16", "title": "Missiles hit Kyiv as a prisoner exchange goes ahead" }
  ]
}
```

| Field | What it holds | Notes |
| --- | --- | --- |
| `days` | seven days, newest first | A day can have an empty `stories` list. Up to 6 stories per section per day. Only stories with a place are kept. |
| `conflicts` | the dated updates from `data/conflicts/` in the same seven days | Copied by the live layer, which only reads the conflict files. On the slider, a conflict's pin lights up on days it has an update and stays faded on the others. |

## data/local.json

Written by the live layer for the local strip under the local map. Weather comes from the [National Weather Service API](https://www.weather.gov/documentation/services-web-api) (free, no key, US only) for each town in `settings.json`'s `local_places`. Roads and events come from `settings.json`'s `local` block.

```json
{
  "updated_at": "2026-12-17T19:37:00Z",
  "weather": [
    {
      "name": "Loveland",
      "lat": 40.3978,
      "lon": -105.075,
      "forecast_api": "https://api.weather.gov/gridpoints/BOU/.../forecast",
      "link": "https://forecast.weather.gov/MapClick.php?lat=40.3978&lon=-105.0750",
      "forecast_updated_at": "2026-12-17T18:50:00+00:00",
      "periods": [
        { "name": "This Afternoon", "is_day": true, "temp": 48, "unit": "F", "short": "Sunny", "wind": "10 mph W", "rain_chance": null }
      ],
      "alerts": [
        { "id": "urn:oid:...", "event": "Winter Weather Advisory", "headline": "...", "severity": "Moderate", "ends": "2026-12-18T12:00:00-07:00" }
      ]
    }
  ],
  "roads": [
    { "name": "I-25 and other Colorado roads", "note": "Live conditions, closures and cameras on CDOT's COtrip", "url": "https://www.cotrip.org/" }
  ],
  "events": [
    { "title": "Things to do in Denver this weekend", "url": "https://...", "source": "Denverite", "area": "Denver", "published_at": "2026-12-11T13:00:00Z" }
  ]
}
```

| Field | What it holds | Notes |
| --- | --- | --- |
| `weather[].periods` | the next four forecast periods | The strip shows the first as the big number and the second underneath. When a fetch fails, the last good forecast stays. |
| `weather[].alerts` | active NWS alerts for that spot | The strip shows each alert once, with the towns it covers. |
| `roads` | links, copied from `settings.json` | CDOT's road data feed needs a registered key, so the strip links to COtrip instead of copying its data. |
| `events` | up to four weekend guides from the last `local.events.max_age_days` days | Articles from `local.events.feeds` whose headline contains one of `local.events.match`, newest first, shown with their date. A WordPress site's search feed (`/?s=this+weekend&feed=rss2`) finds its weekend round-ups even after its main feed has moved past them, where the site allows it (Denverite's search feed refuses automated readers, so its main feed is used). Most outlets post their round-up on Thursday or Friday, so early in the week the list can be empty. Links to the outlet, never a copy of its calendar. |

Outside the US, the weather part finds nothing (the NWS only covers the US) and the strip shows roads and events alone.

## data/markets.json

| Field | Type | Written by | Notes |
| --- | --- | --- | --- |
| `updated_at` | time | live layer | |
| `ai_updated_at`, `summary`, `worth_a_closer_look` | | older | Kept for older forks. The AI pass now writes `data/ai/`. |
| `stocks` | list | live layer | See below. Cards show the symbols in `markets.ticker`. Picked stocks outside the ticker are priced too, for the picks tracker. |

Each stock:

| Field | Type | Written by | Notes |
| --- | --- | --- | --- |
| `symbol` | text | live layer | |
| `name` | text | live layer | |
| `price`, `change`, `change_pct` | number | live layer | `change_pct` is a percent, so `1.27` means 1.27%. |
| `history` | list of numbers | live layer | Oldest first. Drawn as the mini chart. Starts at the previous close, then grows by one price each time the quote changes, up to `markets.history_points` in `settings.json`. |
| `history_at` | list of times or `null`s | live layer | Same length as `history`: when each price was taken. The previous close, and prices saved before this field existed, are `null`. The big chart uses it to show times. |
| `quote_at` | time | live layer | When Finnhub last priced the stock. A new price is only added to `history` when this changes. |
| `why_it_moved`, `past_mentions` | | older | Kept for older forks. The page reads "why it moved" from `data/ai/today.json` and past picks from `data/ai/picks.json`. |

## data/contributed/

Written only by the inbox check (`scripts/process_inbox.py`, run by the "Inbox" Action) from files that agents and people drop in `data/inbox/`. See [ai-access.md](ai-access.md).

| File | Notes |
| --- | --- |
| `data/contributed/stories.json` | `{ "updated_at", "stories": [...] }`. Each story has the same fields as in `data/news.json` plus `contributed_by` and `added_at`, and an `id` that starts with `sub-`. The page shows them with the live layer's stories until they're older than their section keeps stories, with "Added by" and the sender's name on the card. Stories in the `tech` section show on the Tech tab. |
| `data/contributed/notes.json` | `{ "updated_at", "notes": [...] }`, newest first. Each note: `id`, `about` (`news`, `markets`, `site` or `conflict:<id>`), `text`, `sources`, `contributed_by`, `added_at`, `status` (`open` or `read`), and once read, `read_on` and `outcome`. Notes don't show on the page; the AI pass reads them. |

A conflict update from the inbox goes straight into its file in `data/conflicts/`, with a `contributed_by` field on the update.

## data/ai/today.json

Written by the AI pass each morning. It holds the day's briefing for the News tab and the markets brief, "why it moved" notes and "Worth a closer look" picks for the Markets tab. When `date` isn't today, the page says the briefing is from an earlier day.

```json
{
  "date": "2026-12-17",
  "written_at": "2026-12-17T15:45:00Z",
  "news": {
    "headline": "One sentence on the day.",
    "sections": [
      {
        "category": "local",
        "title": "Loveland and Fort Collins",
        "points": [
          {
            "text": "One or two plain sentences.",
            "sources": [{ "name": "North Forty News", "url": "https://..." }],
            "story_ids": ["rss-e30e82c02912"]
          }
        ]
      }
    ]
  },
  "markets": {
    "headline": "A few words on the day in markets",
    "summary": "Three to five sentences: what moved and why.",
    "sources": [{ "name": "...", "url": "https://..." }],
    "why_it_moved": [
      { "symbol": "NVDA", "text": "One or two sentences.", "sources": [{ "name": "...", "url": "https://..." }] }
    ],
    "worth_a_closer_look": [
      {
        "symbol": "MU",
        "name": "Micron Technology",
        "reason": "Why it's worth reading about. Never a buy or sell call.",
        "price_when_picked": 837.84,
        "sources": [{ "name": "...", "url": "https://..." }]
      }
    ],
    "snapshot": [{ "symbol": "SPY", "price": 715.4, "change_pct": 2.77, "quote_at": "..." }],
    "prices_as_of": "2026-12-17T17:30:22Z"
  }
}
```

- Every point, note, pick and the markets summary needs at least one source. `url` can be `null` for a source with no link.
- `category` matches an `id` in `settings.json` → `news.categories`. `story_ids` (optional) are ids from `data/news.json`.
- `why_it_moved` notes show on the matching stock card.
- `tech` (optional) is the Tech tab's briefing, described below.
- `snapshot`, `prices_as_of` and `price_when_picked` are filled in by `python scripts/ai_pass.py finish` from `data/markets.json`. A picked stock outside the ticker has no price until the live layer has run once after the pick.

### news.lens: same story, different lens (optional)

The day's biggest story as outlets in different regions headlined it. The News tab shows the headlines side by side under the globe, then the notes on what differs. Leave `lens` out and the section stays hidden.

```json
"lens": {
  "story": "The Philippine Senate convicts Vice President Sara Duterte",
  "why": "One line on why this story was picked.",
  "story_ids": ["rss-8265865313ca"],
  "headlines": [
    {
      "region": "Europe",
      "outlet": "BBC News",
      "based_in": "London",
      "headline": "Sara Duterte ousted as Philippines vice-president and banned from politics",
      "url": "https://...",
      "published_at": "2026-12-17T11:20:14Z",
      "leads_with": "the removal and ban",
      "via": "CTV News"
    }
  ],
  "differences": [
    { "text": "What one group of outlets stresses that others don't.", "sources": [{ "name": "...", "url": "https://..." }] }
  ]
}
```

- `headline` is quoted exactly as the outlet ran it, and `url` (required) links to that article.
- Use at least two regions, and ideally four or more (for example the US, Europe, the Middle East and Asia, plus the place the story happened). `region` is the outlet's region, not the story's.
- `based_in`, `published_at`, `leads_with` (a few words on what the headline puts first) and `via` (the site it was read on, for a wire story) are optional.
- `differences` describe differences in emphasis, facts and framing. They never say which outlet is right, and each one cites its sources.

### Plain words: simple versions and terms (optional)

The briefing's "Plain words" switch swaps each summary for a simpler version and turns harder words into dotted buttons that explain them. The switch only shows when the points have simple versions.

```json
"news": {
  "headline": "...",
  "headline_simple": "Tech stocks went way back up, the House overruled Trump on the Epstein files, and the Philippines removed its vice president.",
  "sections": [
    { "title": "Europe", "points": [
      { "text": "...", "simple": "UK Prime Minister Andy Burnham says the House of Lords, whose members aren't elected, will be shut down before 2030. ...", "sources": [...] }
    ] }
  ],
  "terms": [
    { "term": "tariff", "match": ["tariffs", "tariff"], "meaning": "A tax a country puts on goods coming in from another country. It makes those goods cost more to buy." }
  ]
},
"markets": { "summary": "...", "summary_simple": "US stocks went up a lot on Thursday, and tech companies went up the most. ..." }
```

- `simple` says the same thing as `text` in everyday words: short sentences, no jargon, names explained ("Zelensky, Ukraine's president"). It uses only facts that are in `text`, adds no opinion, and keeps the point's sources. If one point has `simple`, every point needs one (the checker enforces this).
- `headline_simple` and `markets.summary_simple` do the same for the headline and the markets summary.
- `terms` lists 8 to 15 words a newcomer might not know, each with a one or two sentence `meaning` that is neutral and true everywhere it's used. The first place each term appears in a simple text becomes a button. `match` lists the exact phrases to look for when the simple text words it differently from `term` (for example "said no to" for veto). Matching ignores case.

### tech: the Tech tab's briefing (optional)

A headline and a few sourced points on the day in tech, shown at the top of the Tech tab. Leave `tech` out and the tab shows an empty briefing card above its story cards.

```json
"tech": {
  "headline": "One sentence on the day in tech.",
  "points": [
    {
      "text": "One or two plain sentences.",
      "sources": [{ "name": "Ars Technica", "url": "https://..." }],
      "story_ids": ["sub-3f1c2a9b7d10"]
    }
  ]
}
```

- 3 to 5 points, each with at least one source.
- `story_ids` (optional) are ids of tech stories already on the site, from `data/news.json` (`rss-`) or `data/contributed/stories.json` (`sub-`, added by agents like Gemini).
- The AI pass writes only this block. The Tech tab's cards come from the `tech` section's feeds and from the inbox, so the AI pass adds a new card by sending an inbox file, never by editing those files.

### markets.links: news-to-market links (optional)

Ticker stocks that jumped or dropped, each tied to the story reporters said likely moved it. Under the globe, a chip for each stock draws a line to the story's pin, and the stock's card on the Markets tab says "Likely moved by" with a button to the globe. Leave `links` out and the row stays hidden.

```json
"links": [
  {
    "story": {
      "title": "Commerce Secretary Lutnick defends China chip controls before the Senate Banking Committee",
      "place": "Washington, DC",
      "lat": 38.9072,
      "lon": -77.0369,
      "url": "https://...",
      "source": "Reuters via Investing.com"
    },
    "moves": [
      { "symbol": "NVDA", "text": "Likely moved by Lutnick's Senate testimony. Reuters reports ..." }
    ],
    "sources": [{ "name": "Reuters via Investing.com", "url": "https://..." }]
  }
]
```

- One entry per story. `moves` lists the ticker symbols it likely moved, each with one or two sentences.
- Each `text` says "likely moved by" (the checker requires "likely"). A stock moves for many reasons at once; a link is the cause reporters named, never a certain one, and never a reason to buy, sell or hold.
- Link a move only when a market report you read ties that stock's move to that story. No source, no link.
- `story.place`, `lat` and `lon` put the pin on the globe: where the story happened (for a hearing, the city it was held in).

## data/ai/picks.json

Every "Worth a closer look" pick ever made, oldest first. `scripts/ai_pass.py finish` adds each day's picks. The Markets tab's tracker groups them by symbol and compares the first pick's price with the latest price in `data/markets.json`. The live layer reads this file to know which extra symbols to price.

| Field | Type | Notes |
| --- | --- | --- |
| `updated_at` | time | |
| `picks` | list | Each: `date`, `symbol`, `name`, `reason`, `price_when_picked` (number or `null`), `sources`. |

## data/archive/

| Path | Notes |
| --- | --- |
| `data/archive/index.json` | `{ "updated_at", "days": [dates, newest first], "weekly_reports": [dates, newest first] }`. Rebuilt by `scripts/ai_pass.py` from the folders. |
| `data/archive/<date>/ai.json` | A copy of that day's `data/ai/today.json`. |
| `data/archive/weekly/<date>.json` | The Saturday weekly report, below. |

The Archive tab lists the days and weekly reports and loads each one when it's picked. `?day=2026-12-17#archive` opens a given day.

### Weekly report

```json
{
  "date": "2026-12-19",
  "week_start": "2026-12-13",
  "week_end": "2026-12-19",
  "headline": "One sentence on the week.",
  "sections": [{ "title": "...", "points": [{ "text": "...", "sources": [{ "name": "...", "url": "https://..." }] }] }],
  "markets": {
    "summary": "How the week went.",
    "sources": [{ "name": "...", "url": "https://..." }],
    "week_moves": [{ "symbol": "SPY", "from": 690.1, "to": 715.4, "change_pct": 3.67 }]
  },
  "picks_review": [
    { "symbol": "MU", "picked_on": "2026-12-17", "price_when_picked": 837.84, "price_at_report": 850.2, "change_pct": 1.48, "note": "What happened since." }
  ]
}
```
