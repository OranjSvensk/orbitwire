# Conflicts

The Conflicts tab follows the world's major wars and conflicts. Each one has a rough map, a short neutral overview, key figures, a dated timeline of updates and the sources behind every claim. Conflict zones also get their own red pins on the News tab's globe; tapping one opens that conflict.

Reporting on wars is often one-sided, so the section is built around one rule: **every claim says who made it, and where the sides disagree, their accounts are shown next to each other.** Each conflict draws on sources from the different sides and regions involved, plus independent trackers and international news agencies, and each source is labelled with where it comes from.

## Files

| File | What it holds |
| --- | --- |
| `data/conflicts/index.json` | The list of conflicts, in the order the tab shows them, with a pin location for the globe. |
| `data/conflicts/<id>.json` | One conflict: overview, sides, map areas and places, figures, updates, sources, caveats. |
| `data/conflicts/basemaps/<id>.json` | Country outlines for that conflict's map, made by `scripts/make-conflict-basemaps.mjs`. Don't edit by hand. |
| `js/conflicts.js`, `js/conflict-map.js`, `css/conflicts.css` | The tab and its map. |
| `scripts/check_conflicts.py` | Checks the files. Run it before every commit that touches `data/conflicts/`. |

## index.json

```json
{
  "updated": "2026-12-17",
  "conflicts": [
    { "id": "ukraine", "file": "ukraine.json", "name": "Russia–Ukraine war", "region": "Europe",
      "place": "Eastern Ukraine", "lat": 48.3, "lon": 37.0 }
  ]
}
```

`place`, `lat` and `lon` set the globe pin. Put the pin where most of the fighting is, not at the capital.

## A conflict file

```json
{
  "id": "ukraine",
  "name": "Russia–Ukraine war",
  "region": "Europe",
  "as_of": "2026-12-17",
  "status": "One sentence on where things stand right now.",
  "summary": "Three or four neutral sentences of background.",
  "view": { "bbox": [29.5, 44.2, 40.8, 52.2] },
  "parties": [
    { "id": "russia", "name": "Russia", "color": "a", "note": "Russian armed forces and allied units." },
    { "id": "ukraine", "name": "Ukraine", "color": "b", "note": "Ukrainian armed forces." }
  ],
  "areas": [
    {
      "id": "russian-held", "party": "russia", "label": "Russian-held (rough outline)",
      "clip": ["Ukraine"],
      "note": "Why this outline is rough, and whose maps it follows.",
      "source_ids": ["isw-1214"],
      "polygon": [[37.95, 50.35], [37.7, 49.8], [40.8, 50.6]]
    }
  ],
  "places": [
    { "name": "Kyiv", "lat": 50.45, "lon": 30.52, "kind": "strike",
      "note": "What happened there, and who says so.", "source_ids": ["reuters-1216"] }
  ],
  "figures": [
    { "label": "Ground Russia says it took in 2026", "value": "8,100+ km²",
      "claimed_by": "Russian General Staff", "note": "Optional.", "source_id": "tass-1209" }
  ],
  "updates": [
    {
      "date": "2026-12-16",
      "title": "One-line headline",
      "summary": "Two to four sentences of what happened.",
      "places": ["Kyiv"],
      "disputed": false,
      "accounts": [
        { "side": "ukraine", "who": "Kyiv mayor Vitali Klitschko", "claim": "What they said.", "source_id": "reuters-1216" },
        { "side": "russia", "who": "Russian defence ministry", "claim": "What they said.", "source_id": "reuters-1216" },
        { "side": null, "who": "Institute for the Study of War", "claim": "What the independent tracker said.", "source_id": "isw-1214" }
      ],
      "source_ids": ["reuters-1216"]
    }
  ],
  "sources": [
    { "id": "tass-1209", "name": "TASS", "origin": "Russian state news agency", "side": "russia",
      "date": "2026-12-09", "title": "Headline of the article", "url": "https://tass.com/..." }
  ],
  "caveats": ["Things a reader should keep in mind about this conflict's reporting."]
}
```

Field notes:

- **`parties`**: the main sides, usually two. `color` is `"a"` or `"b"`. The page draws them in plum and teal, which deliberately say nothing about who is in the right. A conflict with more than two sides can give extra sides either color and explain them in `note`.
- **`view.bbox`**: the map's area as `[west, south, east, north]` in degrees. If you change it, run the basemap script (below).
- **`areas`**: rough areas of control, drawn in their side's color. Areas are drawn in order, so put a large base area first and smaller ones after it. `clip` lists country names (as Natural Earth spells them: for example `"Dem. Rep. Congo"`, `"S. Sudan"`) and cuts the shape to those countries, so a polygon can run loosely out to sea or across a border and still look right. Leave `areas` empty when no reliable source maps who holds what; the map then shows places only. Areas are always labelled as rough outlines.
- **`places`**: markers on the map. `kind` is `city` (a reference point), `contested` (fighting or a front line) or `strike` (an attack or air strike). Every place has a `note` and `source_ids`. Places must sit inside `view.bbox`.
- **`figures`**: a few headline numbers. `claimed_by` says whose number it is, because casualty and territory figures are often one side's claim.
- **`updates`**: newest first or in any order; the page sorts them by date. `places` names places from `places` (the page shows them as buttons that move the map there). Set `disputed: true` when the sides' accounts contradict each other or a claim can't be confirmed.
- **`accounts`**: what each side, or an independent source, says about the update. `side` is a party `id`, or `null` for independent trackers, international agencies, the UN and other outside voices.
- **`sources`**: every source used anywhere in the file. `origin` says who runs it and where (for example "Russian state news agency", "Ukrainian independent outlet", "US think tank", "Qatari state-funded broadcaster", "International news agency"). `side` is set only when the source speaks for or is run by one side. `url` is the https link to the article you read; leave it out only if there's no reachable link.

## Updating a conflict (for the daily AI pass)

Do this for each conflict in `data/conflicts/index.json`, in a few minutes each.

1. **Look for news since the conflict's `as_of` date.** Search for the conflict by name and for its main places. Look at sources from each side and from outside it:
   - each side's own outlets and officials (for example TASS and the Russian defence ministry, and Ukrinform and the Ukrainian General Staff; or RSF and SAF statements in Sudan),
   - independent trackers where they exist (ISW and Critical Threats, ACLED, UN agencies such as OCHA and the human rights office, Human Rights Watch, Amnesty),
   - international news agencies and outlets from several regions (Reuters, AP, AFP, BBC, Al Jazeera, Anadolu, RFI, regional papers).
   Don't rely on one outlet, and never only on one side's outlets.
2. **Decide if anything is worth an update.** Add one when something changed: a town changed hands or is claimed to have, a major strike, a ceasefire or talks, a big humanitarian development, or a new figure from a credible source. Quiet days need no update; just leave the file alone.
3. **Write the update** in the shape above, in plain, neutral English:
   - Put the date the event happened (or was reported, if that's all you know) in `date`, as `YYYY-MM-DD`.
   - Say who claims what. Use "Russia's defence ministry said", "the RSF said", "according to the UN", never a bare claim as fact unless independent sources confirm it.
   - Add an `accounts` entry for each side that commented, and one for an independent source when there is one. If only one side has spoken, say so in the summary ("Ukraine has not commented") rather than leaving the reader to assume it's settled.
   - Set `disputed: true` when the accounts contradict each other or the claim is unconfirmed.
   - Keep loaded words out (no "terrorists", "liberated", "occupiers", "regime" in your own voice). If a side uses such words, it's their quote in their account.
4. **Add every new source** to `sources` with `name`, `origin`, `side` (if it speaks for a side), `date`, `title` and `url`. Only cite articles you actually opened and read today. Don't invent facts, figures or links; if you can't source something, leave it out.
5. **Update the rest of the file if needed**: `as_of` to today's date whenever you add an update; `status` if the overall picture changed; `places` for new places in the news (with a note and source); `figures` when a credible newer number replaces an old one (keep `claimed_by`). Keep at most about 8 updates per conflict: drop the oldest ones from `updates`, and remove sources no longer used anywhere.
6. **Map areas change rarely.** Only move an area's polygon when several sources (including an independent tracker) agree that control changed, and move it only roughly; the page labels areas as rough outlines. Never redraw an area from one side's claim alone; put that claim in an update instead.
7. **Run `python3 scripts/check_conflicts.py`** and fix everything it lists.
8. **Update `index.json`'s `updated`** to today's date if you changed any conflict.

Adding or removing a conflict is a bigger change. Only do it when Alex asks, or when a new war clearly belongs in the top handful and you can source it from several sides; then add an `index.json` entry, a conflict file and a basemap.

## Making a basemap

When you add a conflict or change its `view.bbox`, make its basemap from Natural Earth's public-domain outlines:

```bash
mkdir -p /tmp/world-atlas && cd /tmp/world-atlas
npm pack world-atlas@2 && tar xzf world-atlas-*.tgz
cd ~/orbitwire && node scripts/make-conflict-basemaps.mjs /tmp/world-atlas/package
```

The script redraws every basemap, uses detailed outlines for small areas, and shows Crimea as part of Ukraine, as most of the world and the UN recognize it (Natural Earth's default draws it as Russian).

Map data: [Natural Earth](https://www.naturalearthdata.com/), public domain, through the [world-atlas](https://github.com/topojson/world-atlas) package (ISC license).
