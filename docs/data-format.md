# Data format

The page is built from `settings.json` and the files in `data/`. The live layer and the AI pass write these files, and the page only reads them. Any file can be missing: the page shows an empty state instead of breaking.

Times are ISO 8601 in UTC, like `2026-12-17T15:00:00Z`. Dates are `YYYY-MM-DD`.

Set `"sample": true` on a file to show the "sample data" banner. Real data leaves it out or sets it to `false`.

## data/news.json

| Field | Type | Written by | Notes |
| --- | --- | --- | --- |
| `updated_at` | time | live layer | When headlines were last refreshed. |
| `ai_updated_at` | time or `null` | AI pass | When summaries were last written. |
| `summary` | text | AI pass | A line or two about the day. |
| `stories` | list | both | See below. |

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
| `ai_written` | `true` or missing | The AI pass sets this when it rewrites a story's `summary`. The live layer then keeps that summary instead of the feed's. `details` is always kept. |

The live layer makes each story's `id` from its link (`rss-` and 12 letters and numbers), so the same story keeps the same `id` from run to run.

## data/markets.json

| Field | Type | Written by | Notes |
| --- | --- | --- | --- |
| `updated_at` | time | live layer | |
| `ai_updated_at` | time or `null` | AI pass | |
| `summary` | text | AI pass | |
| `stocks` | list | both | See below. Only symbols in `markets.ticker` are shown. |
| `worth_a_closer_look` | list of `{ symbol, date, reason }` | AI pass | Today's picks. |

Each stock:

| Field | Type | Written by | Notes |
| --- | --- | --- | --- |
| `symbol` | text | live layer | |
| `name` | text | live layer | |
| `price`, `change`, `change_pct` | number | live layer | `change_pct` is a percent, so `1.27` means 1.27%. |
| `history` | list of numbers | live layer | Oldest first. Drawn as the mini chart. Starts at the previous close, then grows by one price each time the quote changes, up to `markets.history_points` in `settings.json`. |
| `history_at` | list of times or `null`s | live layer | Same length as `history`: when each price was taken. The previous close, and prices saved before this field existed, are `null`. The big chart uses it to show times. |
| `quote_at` | time | live layer | When Finnhub last priced the stock. A new price is only added to `history` when this changes. |
| `why_it_moved` | text or `null` | AI pass | |
| `past_mentions` | list of `{ date, note }` | AI pass | |

## data/picks.json

The tracker for "Worth a closer look" picks.

| Field | Type | Notes |
| --- | --- | --- |
| `updated_at` | time | |
| `picks` | list | Each: `symbol`, `first_picked` (date), `price_when_picked`, `latest_price`, `times_picked`. The live layer keeps `latest_price` current; the AI pass adds picks. |

## data/archive/index.json

Not shown on the page yet. Planned shape:

| Field | Type | Notes |
| --- | --- | --- |
| `days` | list of dates | Each day gets a folder like `data/archive/2026-12-17/` with that day's `news.json` and `markets.json`. |
| `weekly_reports` | list of dates | Saturday reports. |
