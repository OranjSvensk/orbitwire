"""Helper for Orbitwire's daily AI pass.

The AI pass is a person or an AI assistant that reads the day's headlines
and prices, writes a short briefing, and picks a few stocks worth reading
about. This script does the bookkeeping around that writing, so it's the
same every day:

    python scripts/ai_pass.py context
        Prints today's headlines (with story ids and links) and the latest
        prices, compactly, as material to write from.

    python scripts/ai_pass.py finish
        Checks data/ai/today.json, fills in prices from data/markets.json,
        adds today's picks to the picks log (data/ai/picks.json), copies the
        day to the archive (data/archive/<date>/ai.json) and updates
        data/archive/index.json. Safe to run more than once a day.

    python scripts/ai_pass.py week [YYYY-MM-DD]
        Prints the 7 days up to that date (default today): archived
        briefings and picks, plus how prices moved, as material for the
        Saturday weekly report.

    python scripts/ai_pass.py finish-week YYYY-MM-DD
        Checks data/archive/weekly/<date>.json and adds it to the index.

The live layer (scripts/update_live.py) never writes these files, and this
script never writes the live layer's files, so the two can't overwrite
each other. The file shapes are in docs/data-format.md.

Orbitwire is for learning. Nothing here is investment advice.
"""

import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
SETTINGS_FILE = ROOT / "settings.json"
NEWS_FILE = ROOT / "data" / "news.json"
CONTRIBUTED_FILE = ROOT / "data" / "contributed" / "stories.json"
MARKETS_FILE = ROOT / "data" / "markets.json"
AI_DIR = ROOT / "data" / "ai"
TODAY_FILE = AI_DIR / "today.json"
PICKS_FILE = AI_DIR / "picks.json"
ARCHIVE_DIR = ROOT / "data" / "archive"
INDEX_FILE = ARCHIVE_DIR / "index.json"
WEEKLY_DIR = ARCHIVE_DIR / "weekly"

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# Words that read like telling someone what to do with their money.
# Orbitwire explains; it never advises. These only raise a warning.
ADVICE_RE = re.compile(
    r"\b(you should (buy|sell)|buy now|sell now|strong buy|price target|"
    r"time to (buy|sell)|load up|guaranteed|can't lose)\b",
    re.IGNORECASE,
)


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_json(path, fallback=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return fallback


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"  wrote {path.relative_to(ROOT)}")


# ---------------------------------------------------------------------------
# context
# ---------------------------------------------------------------------------

def cmd_context():
    settings = read_json(SETTINGS_FILE, {})
    labels = {c["id"]: c["label"] for c in settings.get("news", {}).get("categories", [])}
    news = read_json(NEWS_FILE, {})
    markets = read_json(MARKETS_FILE, {})
    print(f"Headlines (updated {news.get('updated_at')})")
    current = None
    for s in news.get("stories", []):
        if s.get("category") != current:
            current = s.get("category")
            print(f"\n## {current}: {labels.get(current, current)}")
        src = (s.get("sources") or [{}])[0]
        print(f"- [{s['id']}] {s['title']} ({src.get('name')}, {s.get('published_at', '')[:16]}Z)")
        print(f"    {src.get('url')}")
        if s.get("summary"):
            print(f"    {s['summary'][:220]}")
    # Stories agents added through the inbox (for example Gemini's tech
    # stories). They're already on the site, so build on them and don't
    # send them again.
    contributed = read_json(CONTRIBUTED_FILE, {}).get("stories", [])
    if contributed:
        print(f"\nAdded through the inbox (already on the site; don't send these again)")
        for s in contributed:
            src = (s.get("sources") or [{}])[0]
            label = labels.get(s.get("category"), s.get("category"))
            print(f"- [{s['id']}] ({label}, added by {s.get('contributed_by')}) {s['title']} ({src.get('name')}, {str(s.get('published_at', ''))[:16]}Z)")
            print(f"    {src.get('url')}")
    print(f"\nPrices (updated {markets.get('updated_at')}; change is since the previous close)")
    for s in markets.get("stocks", []):
        print(f"- {s['symbol']:6} {s['price']:>10}  {s['change']:+.2f} ({s['change_pct']:+.2f}%)  as of {s.get('quote_at')}  {s.get('name', '')}")


# ---------------------------------------------------------------------------
# finish
# ---------------------------------------------------------------------------

def check_sources(sources, where, problems):
    if not sources:
        problems.append(f"{where}: needs at least one source")
        return
    for src in sources:
        if not src.get("name"):
            problems.append(f"{where}: a source has no name")
        url = src.get("url")
        if url is not None and urlparse(url).scheme not in ("http", "https"):
            problems.append(f"{where}: source link must start with http or https ({url})")


def check_text(text, where, warnings):
    if text and ADVICE_RE.search(text):
        warnings.append(f"{where}: reads like advice ({ADVICE_RE.search(text).group(0)!r}). Reword it as information.")


def check_lens(lens, problems, warnings):
    """news.lens (optional): one story's headlines from several regions."""
    if not lens:
        return
    if not lens.get("story"):
        problems.append("news.lens: needs story")
    headlines = lens.get("headlines") or []
    if len(headlines) < 2:
        problems.append("news.lens: needs at least two headlines")
    regions = {h.get("region") for h in headlines}
    if len(regions) < 2:
        problems.append("news.lens: headlines should come from at least two regions")
    for i, h in enumerate(headlines):
        where = f"news.lens.headlines[{i}] ({h.get('outlet')})"
        for key in ("region", "outlet", "headline"):
            if not h.get(key):
                problems.append(f"{where}: needs {key}")
        url = h.get("url")
        if not url or urlparse(url).scheme not in ("http", "https"):
            problems.append(f"{where}: needs a link to the article (http or https)")
    for i, d in enumerate(lens.get("differences") or []):
        where = f"news.lens.differences[{i}]"
        if not d.get("text"):
            problems.append(f"{where}: needs text")
        check_text(d.get("text"), where, warnings)
        check_sources(d.get("sources"), where, problems)


def check_links(links, problems, warnings):
    """markets.links (optional): stocks and the story that likely moved them."""
    for i, link in enumerate(links or []):
        where = f"markets.links[{i}]"
        story = link.get("story") or {}
        for key in ("title", "place"):
            if not story.get(key):
                problems.append(f"{where}.story: needs {key}")
        lat, lon = story.get("lat"), story.get("lon")
        if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)) or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            problems.append(f"{where}.story: needs lat and lon as numbers")
        url = story.get("url")
        if not url or urlparse(url).scheme not in ("http", "https"):
            problems.append(f"{where}.story: needs a link to the story (http or https)")
        moves = link.get("moves") or []
        if not moves:
            problems.append(f"{where}: needs at least one move")
        for j, move in enumerate(moves):
            spot = f"{where}.moves[{j}]"
            if not move.get("symbol") or not move.get("text"):
                problems.append(f"{spot}: needs symbol and text")
            elif "likely" not in move["text"].lower():
                problems.append(f"{spot}: say \"likely moved by\". A link is a likely cause, never a certain one")
            check_text(move.get("text"), spot, warnings)
        check_sources(link.get("sources"), where, problems)


def check_tech(tech, problems, warnings):
    """tech (optional): the Tech tab's briefing, a headline and sourced points."""
    if tech is None:
        return
    if not tech.get("headline"):
        problems.append("tech.headline is missing")
    check_text(tech.get("headline"), "tech.headline", warnings)
    points = tech.get("points") or []
    if not points:
        problems.append("tech.points is empty; leave tech out on a day with no tech briefing")
    for j, point in enumerate(points):
        where = f"tech.points[{j}]"
        if not point.get("text"):
            problems.append(f"{where}: needs text")
        check_text(point.get("text"), where, warnings)
        check_sources(point.get("sources"), where, problems)


def check_plain(news, markets, problems, warnings):
    """The Plain words versions are optional, but if one point has one,
    every point should, so the switch never shows half a briefing."""
    points = [p for s in news.get("sections") or [] for p in s.get("points") or []]
    simple = [p for p in points if p.get("simple")]
    if simple and len(simple) != len(points):
        problems.append(f"plain words: {len(simple)} of {len(points)} points have a simple version; write one for every point or none")
    if simple and not news.get("headline_simple"):
        warnings.append("plain words: news.headline_simple is missing, so the headline stays in its usual words")
    for i, p in enumerate(simple):
        check_text(p.get("simple"), f"plain words, point {i + 1}", warnings)
    check_text(markets.get("summary_simple"), "markets.summary_simple", warnings)
    for i, term in enumerate(news.get("terms") or []):
        if not term.get("term") or not term.get("meaning"):
            problems.append(f"news.terms[{i}]: needs term and meaning")
        texts = " ".join([p.get("simple", "") for p in simple] + [markets.get("summary_simple") or ""]).lower()
        if not any(w.lower() in texts for w in (term.get("match") or []) + [term.get("term") or ""] if w):
            warnings.append(f"news.terms[{i}] ({term.get('term')}): doesn't appear in any simple text, so nobody can tap it")


def check_day(day):
    """Returns (problems, warnings). Problems stop the run; warnings don't."""
    problems, warnings = [], []
    if not DATE_RE.match(str(day.get("date", ""))):
        problems.append("date must be YYYY-MM-DD")
    news = day.get("news") or {}
    if not news.get("headline"):
        problems.append("news.headline is missing")
    check_text(news.get("headline"), "news.headline", warnings)
    sections = news.get("sections") or []
    if not sections:
        problems.append("news.sections is empty")
    for i, section in enumerate(sections):
        where = f"news.sections[{i}] ({section.get('title')})"
        if not section.get("title"):
            problems.append(f"{where}: needs a title")
        points = section.get("points") or []
        if not points:
            problems.append(f"{where}: needs at least one point")
        for j, point in enumerate(points):
            if not point.get("text"):
                problems.append(f"{where}.points[{j}]: needs text")
            check_text(point.get("text"), f"{where}.points[{j}]", warnings)
            check_sources(point.get("sources"), f"{where}.points[{j}]", problems)

    check_lens(news.get("lens"), problems, warnings)
    check_tech(day.get("tech"), problems, warnings)

    m = day.get("markets") or {}
    check_plain(news, m, problems, warnings)
    if not m.get("summary"):
        problems.append("markets.summary is missing")
    check_text(m.get("summary"), "markets.summary", warnings)
    check_sources(m.get("sources"), "markets.summary", problems)
    check_links(m.get("links"), problems, warnings)
    for i, note in enumerate(m.get("why_it_moved") or []):
        where = f"markets.why_it_moved[{i}] ({note.get('symbol')})"
        if not note.get("symbol") or not note.get("text"):
            problems.append(f"{where}: needs symbol and text")
        check_text(note.get("text"), where, warnings)
        check_sources(note.get("sources"), where, problems)
    for i, pick in enumerate(m.get("worth_a_closer_look") or []):
        where = f"markets.worth_a_closer_look[{i}] ({pick.get('symbol')})"
        if not pick.get("symbol") or not pick.get("reason"):
            problems.append(f"{where}: needs symbol and reason")
        check_text(pick.get("reason"), where, warnings)
        check_sources(pick.get("sources"), where, problems)
    return problems, warnings


def cmd_finish():
    day = read_json(TODAY_FILE)
    if day is None:
        sys.exit("data/ai/today.json is missing or isn't valid JSON.")

    problems, warnings = check_day(day)
    for w in warnings:
        print(f"Warning: {w}")
    if problems:
        print("Fix these in data/ai/today.json, then run finish again:")
        for p in problems:
            print(f"  - {p}")
        sys.exit(1)

    markets = read_json(MARKETS_FILE, {})
    prices = {s["symbol"]: s for s in markets.get("stocks", [])}
    m = day["markets"]
    day.setdefault("written_at", now_iso())
    m.setdefault("headline", "")
    m.setdefault("why_it_moved", [])
    m.setdefault("worth_a_closer_look", [])

    # A snapshot of the ticker's prices, so an archived day shows how
    # things stood that morning without needing the live files.
    m["snapshot"] = [
        {"symbol": s["symbol"], "price": s["price"], "change_pct": s["change_pct"], "quote_at": s.get("quote_at")}
        for s in markets.get("stocks", [])
    ]
    m["prices_as_of"] = markets.get("updated_at")

    # Fill in each pick's price from the live layer when it has one.
    missing = []
    for pick in m["worth_a_closer_look"]:
        if pick.get("price_when_picked") is None:
            stock = prices.get(pick["symbol"])
            if stock:
                pick["price_when_picked"] = stock["price"]
            else:
                pick["price_when_picked"] = None
                missing.append(pick["symbol"])
    write_json(TODAY_FILE, day)

    # The picks log: today's picks replace any earlier entries for today,
    # so running finish twice doesn't count a pick twice.
    log = read_json(PICKS_FILE, {"picks": []})
    log["picks"] = [p for p in log.get("picks", []) if p.get("date") != day["date"]]
    for pick in m["worth_a_closer_look"]:
        log["picks"].append({
            "date": day["date"],
            "symbol": pick["symbol"],
            "name": pick.get("name"),
            "reason": pick["reason"],
            "price_when_picked": pick.get("price_when_picked"),
            "sources": pick.get("sources", []),
        })
    log["picks"].sort(key=lambda p: p["date"])
    log["updated_at"] = now_iso()
    write_json(PICKS_FILE, log)

    # Archive the day and update the index.
    write_json(ARCHIVE_DIR / day["date"] / "ai.json", day)
    update_index()

    if missing:
        print("\nThese picks have no price yet because the live layer doesn't follow them yet:")
        print("  " + ", ".join(missing))
        print("Push, run the Live update workflow so it prices them, pull, then run finish again.")
    print("\nDone.")


def update_index():
    days = sorted(
        (p.parent.name for p in ARCHIVE_DIR.glob("*/ai.json") if DATE_RE.match(p.parent.name)),
        reverse=True,
    )
    weeks = sorted(
        (p.stem for p in WEEKLY_DIR.glob("*.json") if DATE_RE.match(p.stem)),
        reverse=True,
    )
    write_json(INDEX_FILE, {"updated_at": now_iso(), "days": days, "weekly_reports": weeks})


# ---------------------------------------------------------------------------
# week
# ---------------------------------------------------------------------------

def cmd_week():
    today = date.today()
    if len(sys.argv) > 2:
        today = date.fromisoformat(sys.argv[2])
    start = today - timedelta(days=6)
    print(f"Week {start} to {today}")
    markets = read_json(MARKETS_FILE, {})
    prices = {s["symbol"]: s["price"] for s in markets.get("stocks", [])}

    first_snapshot = None
    for path in sorted(ARCHIVE_DIR.glob("*/ai.json")):
        if not DATE_RE.match(path.parent.name) or not (str(start) <= path.parent.name <= str(today)):
            continue
        day = read_json(path, {})
        if first_snapshot is None:
            first_snapshot = {s["symbol"]: s["price"] for s in day.get("markets", {}).get("snapshot", [])}
        print(f"\n## {day.get('date')}: {day.get('news', {}).get('headline')}")
        for section in day.get("news", {}).get("sections", []):
            for point in section.get("points", []):
                print(f"- [{section.get('title')}] {point.get('text')}")
        print(f"Markets: {day.get('markets', {}).get('summary')}")
        for pick in day.get("markets", {}).get("worth_a_closer_look", []):
            print(f"Pick: {pick['symbol']} at {pick.get('price_when_picked')}: {pick['reason']}")

    if first_snapshot:
        print("\nWeek moves (first archived price this week -> latest live price)")
        for symbol, start_price in first_snapshot.items():
            now = prices.get(symbol)
            if now and start_price:
                print(f"- {symbol:6} {start_price} -> {now} ({(now - start_price) / start_price * 100:+.2f}%)")

    print("\nPicks this week (price when picked -> latest live price)")
    log = read_json(PICKS_FILE, {"picks": []})
    for pick in log.get("picks", []):
        if str(start) <= pick["date"] <= str(today):
            then, now = pick.get("price_when_picked"), prices.get(pick["symbol"])
            change = f"{(now - then) / then * 100:+.2f}%" if then and now else "no price"
            print(f"- {pick['date']} {pick['symbol']}: {then} -> {now} ({change})")


def cmd_finish_week():
    if len(sys.argv) < 3 or not DATE_RE.match(sys.argv[2]):
        sys.exit("Usage: python scripts/ai_pass.py finish-week YYYY-MM-DD")
    path = WEEKLY_DIR / f"{sys.argv[2]}.json"
    report = read_json(path)
    if report is None:
        sys.exit(f"{path.relative_to(ROOT)} is missing or isn't valid JSON.")
    problems, warnings = [], []
    for key in ("date", "week_start", "week_end", "headline", "sections", "markets"):
        if not report.get(key):
            problems.append(f"{key} is missing")
    check_text(report.get("headline"), "headline", warnings)
    for i, section in enumerate(report.get("sections") or []):
        for j, point in enumerate(section.get("points") or []):
            where = f"sections[{i}].points[{j}]"
            check_text(point.get("text"), where, warnings)
            check_sources(point.get("sources"), where, problems)
    check_text((report.get("markets") or {}).get("summary"), "markets.summary", warnings)
    check_sources((report.get("markets") or {}).get("sources"), "markets.summary", problems)
    for i, r in enumerate(report.get("picks_review") or []):
        check_text(r.get("note"), f"picks_review[{i}]", warnings)
    for w in warnings:
        print(f"Warning: {w}")
    if problems:
        print("Fix these, then run finish-week again:")
        for p in problems:
            print(f"  - {p}")
        sys.exit(1)
    report.setdefault("written_at", now_iso())
    write_json(path, report)
    update_index()
    print("Done.")


def main():
    commands = {
        "context": cmd_context,
        "finish": cmd_finish,
        "week": cmd_week,
        "finish-week": cmd_finish_week,
        "index": update_index,
    }
    if len(sys.argv) < 2 or sys.argv[1] not in commands:
        sys.exit(__doc__)
    commands[sys.argv[1]]()


if __name__ == "__main__":
    main()
