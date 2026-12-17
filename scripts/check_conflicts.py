#!/usr/bin/env python3
"""Check the conflict files in data/conflicts/ before they're committed.

Run it from the repo root:

    python3 scripts/check_conflicts.py

It checks that every file in data/conflicts/index.json exists and parses,
that the required fields are there, that every source id a claim points to
is listed under "sources", that every account and source names a real side
(or none), that each source says where it comes from, that each conflict's
updates draw on more than one side or an independent source, and that each
map has a basemap. It prints the problems it finds and exits with 1 if
there are any, so a run can't skip past them.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / "data" / "conflicts"
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
KINDS = {"city", "contested", "strike"}
COLORS = {"a", "b"}


def check_conflict(entry, problems):
    cid = entry.get("id", "?")
    path = FOLDER / entry.get("file", f"{cid}.json")
    say = lambda msg: problems.append(f"{cid}: {msg}")

    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        say(f"{path.relative_to(ROOT)} is missing")
        return
    except json.JSONDecodeError as error:
        say(f"{path.relative_to(ROOT)} isn't valid JSON ({error})")
        return

    for field in ("id", "name", "region", "as_of", "status", "summary", "view", "parties", "areas", "places", "updates", "sources"):
        if field not in data:
            say(f'missing "{field}"')
    if data.get("id") != cid:
        say(f'"id" is {data.get("id")!r} but index.json says {cid!r}')
    if not DATE.match(str(data.get("as_of", ""))):
        say('"as_of" should be a date like 2026-12-17')

    bbox = (data.get("view") or {}).get("bbox")
    if not (isinstance(bbox, list) and len(bbox) == 4 and bbox[0] < bbox[2] and bbox[1] < bbox[3]):
        say('"view.bbox" should be [west, south, east, north]')

    basemap_path = FOLDER / "basemaps" / f"{cid}.json"
    countries = set()
    if not basemap_path.exists():
        say(f"no basemap; run scripts/make-conflict-basemaps.mjs (see docs/conflicts.md)")
    else:
        basemap = json.loads(basemap_path.read_text(encoding="utf-8"))
        countries = {c["name"] for c in basemap.get("countries", [])}
        if bbox and basemap.get("view_bbox") != bbox:
            say("view.bbox changed since the basemap was made; run scripts/make-conflict-basemaps.mjs again")

    parties = {p.get("id"): p for p in data.get("parties", [])}
    for p in parties.values():
        if p.get("color") not in COLORS:
            say(f'side {p.get("id")!r} needs "color": "a" or "b"')

    sources = {}
    for s in data.get("sources", []):
        sid = s.get("id")
        if sid in sources:
            say(f"source id {sid!r} is listed twice")
        sources[sid] = s
        if not s.get("name"):
            say(f'source {sid!r} has no "name"')
        if not s.get("origin"):
            say(f'source {sid!r} has no "origin" (who runs it and where, e.g. "Russian state news agency")')
        if s.get("side") and s["side"] not in parties:
            say(f'source {sid!r} has side {s["side"]!r}, which isn\'t one of the sides')
        if s.get("date") and not DATE.match(s["date"]):
            say(f'source {sid!r} date should look like 2026-12-17')
        url = s.get("url")
        if url and not url.startswith("https://"):
            say(f'source {sid!r} url should start with https://')

    def need(ids, where):
        if not ids:
            say(f"{where} has no source")
        for sid in ids or []:
            if sid not in sources:
                say(f"{where} points to source {sid!r}, which isn't in sources")

    places = set()
    for place in data.get("places", []):
        name = place.get("name", "?")
        places.add(name)
        if place.get("kind", "city") not in KINDS:
            say(f'place {name!r} kind should be one of {sorted(KINDS)}')
        if not isinstance(place.get("lat"), (int, float)) or not isinstance(place.get("lon"), (int, float)):
            say(f"place {name!r} needs numeric lat and lon")
        elif bbox and not (bbox[0] <= place["lon"] <= bbox[2] and bbox[1] <= place["lat"] <= bbox[3]):
            say(f"place {name!r} is outside view.bbox, so it won't show on the map")
        need(place.get("source_ids"), f"place {name!r}")

    for area in data.get("areas", []):
        aid = area.get("id", "?")
        if area.get("party") not in parties:
            say(f'area {aid!r} party {area.get("party")!r} isn\'t one of the sides')
        if len(area.get("polygon", [])) < 3:
            say(f"area {aid!r} polygon needs at least 3 points")
        for name in area.get("clip", []):
            if countries and name not in countries:
                say(f"area {aid!r} clips to {name!r}, which isn't in the basemap (check the Natural Earth name)")
        need(area.get("source_ids"), f"area {aid!r}")

    for fig in data.get("figures", []):
        if not fig.get("claimed_by"):
            say(f'figure {fig.get("label")!r} needs "claimed_by"')
        need([fig.get("source_id")] if fig.get("source_id") else [], f'figure {fig.get("label")!r}')

    updates = data.get("updates", [])
    if not updates:
        say("has no updates")
    seen_sides = set()
    for u in updates:
        where = f'update {u.get("date")} "{(u.get("title") or "")[:40]}"'
        if not DATE.match(str(u.get("date", ""))):
            say(f"{where}: date should look like 2026-12-17")
        for field in ("title", "summary"):
            if not u.get(field):
                say(f'{where}: missing "{field}"')
        need(u.get("source_ids"), where)
        for name in u.get("places", []):
            if name not in places:
                say(f"{where}: place {name!r} isn't in places, so it can't be shown on the map")
        for a in u.get("accounts", []):
            if a.get("side") and a["side"] not in parties:
                say(f'{where}: account side {a["side"]!r} isn\'t one of the sides')
            seen_sides.add(a.get("side"))
            need([a.get("source_id")] if a.get("source_id") else [], f"{where}: account by {a.get('who')!r}")
    for sid in {sid for u in updates for sid in u.get("source_ids", [])}:
        if sid in sources:
            seen_sides.add(sources[sid].get("side"))
    if len(seen_sides) < 2:
        say("every update comes from one side; add accounts from another side or an independent source")

    if data.get("as_of") and updates:
        newest = max(u.get("date", "") for u in updates)
        if newest > data["as_of"]:
            say(f'"as_of" ({data["as_of"]}) is older than the newest update ({newest})')


def main():
    problems = []
    try:
        index = json.loads((FOLDER / "index.json").read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError) as error:
        print(f"data/conflicts/index.json: {error}")
        return 1
    ids = [e.get("id") for e in index.get("conflicts", [])]
    if len(ids) != len(set(ids)):
        problems.append("index.json lists the same conflict twice")
    for entry in index.get("conflicts", []):
        for field in ("id", "file", "name", "region", "place", "lat", "lon"):
            if field not in entry:
                problems.append(f'index.json: {entry.get("id", "?")} is missing "{field}"')
        check_conflict(entry, problems)

    if problems:
        print("Problems in data/conflicts:")
        for p in problems:
            print(f"  - {p}")
        return 1
    print(f"data/conflicts looks good ({len(ids)} conflicts).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
