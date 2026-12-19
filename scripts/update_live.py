"""Orbitwire live layer: refreshes headlines and stock prices with no AI.

What it does, in order:
  1. Reads settings.json for your news feeds and the symbols in your
     market ticker.
  2. News: downloads each RSS or Atom feed, keeps the newest stories in each
     category, gives each story a place on the globe when its headline names
     one (see scripts/places.json), and writes data/news.json.
     It also keeps data/news-week.json: the located stories of the last
     seven days, one list per day, plus the dated conflict updates from
     data/conflicts/, for the time slider under the globe.
  3. Local strip: the National Weather Service forecast and any active
     alerts for each town in settings.json's local_places (free, no key),
     plus this week's "things to do this weekend" articles from the
     local.events feeds, written to data/local.json.
  4. Markets: if a Finnhub API key is set (FINNHUB_API_KEY), gets the latest
     price for each ticker symbol, adds it (and its time) to that symbol's
     chart history, and writes
     data/markets.json. With no key, this part is skipped and the
     headlines still update.
  5. A file is only rewritten when its contents really changed, so the
     GitHub Action only makes a commit when there is something new.

It uses only Python's standard library, so there is nothing to install.

Run it yourself from the repo folder:
    python scripts/update_live.py
    FINNHUB_API_KEY=your_key python scripts/update_live.py

Orbitwire is for learning. Nothing here is investment advice.
"""

import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent  # the repo folder
SETTINGS_FILE = ROOT / "settings.json"
PLACES_FILE = ROOT / "scripts" / "places.json"
NEWS_FILE = ROOT / "data" / "news.json"
WEEK_FILE = ROOT / "data" / "news-week.json"
CONFLICTS_DIR = ROOT / "data" / "conflicts"
WEEK_DAYS = 7              # how many days the time slider covers, today included
WEEK_PER_CATEGORY = 6      # stories kept per category per day
MARKETS_FILE = ROOT / "data" / "markets.json"
LOCAL_FILE = ROOT / "data" / "local.json"
NWS_URL = "https://api.weather.gov"
FORECAST_PERIODS = 4      # periods kept per town: today, tonight, tomorrow, ...
EVENTS_MAX = 4            # weekend guides shown in the local strip
# The AI pass's log of "Worth a closer look" picks. The live layer only
# reads it, to price picked stocks that aren't in the ticker.
AI_PICKS_FILE = ROOT / "data" / "ai" / "picks.json"

USER_AGENT = "Orbitwire live layer (+https://github.com/OranjSvensk/orbitwire)"
FINNHUB_URL = "https://finnhub.io/api/v1"
SUMMARY_LENGTH = 280  # longest card summary, in characters


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def now_utc():
    return datetime.now(timezone.utc)


def iso(moment):
    """2026-12-17T15:00:00Z, the time format the page expects."""
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_json(path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return fallback


def write_if_changed(path, data):
    """Write the file only if something other than the timestamps changed.

    Every run sets a new updated_at, so comparing whole files would make a
    commit every 30 minutes even when the news hasn't moved.
    """
    def without_times(d):
        return {k: v for k, v in d.items() if k != "updated_at"}

    old = read_json(path, None)
    if old is not None and without_times(old) == without_times(data):
        print(f"  {path.relative_to(ROOT)}: no change")
        return False
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"  {path.relative_to(ROOT)}: updated")
    return True


def fetch(url, timeout=20, accept=None):
    """Download a URL and return the raw bytes."""
    headers = {"User-Agent": USER_AGENT}
    if accept:
        headers["Accept"] = accept
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


# ---------------------------------------------------------------------------
# News
# ---------------------------------------------------------------------------

def local_name(tag):
    """'{http://www.w3.org/2005/Atom}entry' -> 'entry'. Feeds mix namespaces."""
    return tag.rsplit("}", 1)[-1].lower()


def child_text(item, *names):
    """Text of the first child element whose name is in names."""
    for child in item:
        if local_name(child.tag) in names and (child.text or "").strip():
            return child.text.strip()
    return ""


def item_link(item):
    """RSS puts the link in <link>text</link>, Atom in <link href="...">."""
    for child in item:
        if local_name(child.tag) != "link":
            continue
        if child.get("href") and child.get("rel", "alternate") == "alternate":
            return child.get("href").strip()
        if (child.text or "").strip():
            return child.text.strip()
    return child_text(item, "guid", "id")


def parse_date(text):
    """Feeds use either RFC 822 dates (RSS) or ISO 8601 dates (Atom)."""
    if not text:
        return None
    try:
        moment = parsedate_to_datetime(text)
    except (TypeError, ValueError):
        moment = None
    if moment is None:
        try:
            moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment


def clean_text(raw):
    """Strip HTML tags and extra spaces from a feed's description."""
    text = re.sub(r"<[^>]+>", " ", raw or "")
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def shorten(text, limit=SUMMARY_LENGTH):
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:.")
    return cut + "…"


def safe_url(url):
    """Only keep normal web links, so a feed can't sneak in javascript: links."""
    return url if urllib.parse.urlparse(url).scheme in ("http", "https") else None


def read_feed(feed):
    """Download one feed and return its stories as simple dicts."""
    root = ET.fromstring(fetch(feed["url"]))
    items = [el for el in root.iter() if local_name(el.tag) in ("item", "entry")]
    stories = []
    for item in items:
        title = clean_text(child_text(item, "title"))
        link = safe_url(item_link(item))
        if not title or not link:
            continue
        stories.append({
            "title": title,
            "link": link,
            "summary": shorten(clean_text(child_text(item, "description", "summary", "content"))),
            "published": parse_date(child_text(item, "pubdate", "published", "updated", "date")),
            "source": feed["name"],
        })
    return stories


def load_places(settings):
    """Places to look for in headlines: your local places first, then places.json."""
    places = []
    for p in settings.get("local_places", []) + read_json(PLACES_FILE, {}).get("places", []):
        for word in [p["name"]] + p.get("also", []):
            # The (?<!...) and (?!...) parts make sure the word stands on its
            # own, so "Niger" doesn't match inside "Nigeria".
            pattern = re.compile(r"(?<![\w-])" + re.escape(word) + r"(?![\w-])")
            places.append((pattern, {"name": p["name"], "lat": p["lat"], "lon": p["lon"]}))
    return places


def find_place(text, places):
    """The place the text names first (a longer name wins a tie, so
    'Mexico City' beats 'Mexico')."""
    best = None
    for pattern, place in places:
        match = pattern.search(text)
        if match and (best is None or (match.start(), -len(match.group())) < best[0]):
            best = ((match.start(), -len(match.group())), place)
    return best[1] if best else None


def story_id(link):
    """A short id that stays the same every run for the same link."""
    return "rss-" + hashlib.sha1(link.encode("utf-8")).hexdigest()[:12]


def same_story_key(title):
    """Two outlets often run the same wire story. Compare titles loosely."""
    return re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()


def update_news(settings):
    print("News")
    news_settings = settings.get("news", {})
    per_category = news_settings.get("stories_per_category", 6)
    # Headlines with any of these words are left out (ads, betting promos...).
    skip_words = [w.lower() for w in news_settings.get("skip_words", [])]
    places = load_places(settings)
    old = read_json(NEWS_FILE, {})
    old_stories = [] if old.get("sample") else old.get("stories", [])
    old_by_id = {s["id"]: s for s in old_stories}

    stories = []
    week_items = []  # every story read this run, for data/news-week.json
    seen_links, seen_titles = set(), set()
    for category in news_settings.get("categories", []):
        feeds = category.get("feeds", [])
        max_age = timedelta(hours=category.get("max_age_hours", news_settings.get("max_age_hours", 48)))
        found, worked = [], 0
        for feed in feeds:
            try:
                items = read_feed(feed)
                worked += 1
                print(f"  {category['id']}: {feed['name']}: found {len(items)}")
                found.extend(items)
            except (urllib.error.URLError, TimeoutError, ET.ParseError, ValueError) as error:
                print(f"  {category['id']}: {feed['name']}: couldn't read ({error})")

        if feeds and worked == 0:
            # Every feed in this category failed this time. Keep what we had
            # rather than leave the section empty.
            stories.extend(s for s in old_stories if s.get("category") == category["id"])
            continue

        week_items.extend((category, f) for f in found)

        # Newest first, drop old stories and repeats, keep the top few.
        found = [f for f in found if f["published"] is None or now_utc() - f["published"] <= max_age]
        found = [f for f in found if not any(w in f["title"].lower() for w in skip_words)]
        found.sort(key=lambda f: f["published"] or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
        kept = 0
        for f in found:
            title_key = same_story_key(f["title"])
            if f["link"] in seen_links or title_key in seen_titles:
                continue
            seen_links.add(f["link"])
            seen_titles.add(title_key)

            sid = story_id(f["link"])
            previous = old_by_id.get(sid, {})
            location = find_place(f["title"], places) or find_place(f["summary"], places) or category.get("location")
            stories.append({
                "id": sid,
                "category": category["id"],
                "title": f["title"],
                # The AI pass may have written a better summary and details. Keep them.
                "summary": previous.get("summary") if previous.get("ai_written") else f["summary"],
                "details": previous.get("details"),
                "location": location,
                "published_at": iso(f["published"]) if f["published"] else previous.get("published_at") or iso(now_utc()),
                "sources": [{"name": f["source"], "url": f["link"]}],
                **({"ai_written": True} if previous.get("ai_written") else {}),
            })
            kept += 1
            if kept >= category.get("stories_per_category", per_category):
                break

    data = {
        "updated_at": iso(now_utc()),
        "ai_updated_at": None if old.get("sample") else old.get("ai_updated_at"),
        "summary": "" if old.get("sample") else old.get("summary", ""),
        "stories": stories,
    }
    update_week(settings, week_items, places, skip_words)
    if not stories:
        print("  No stories at all this run, so data/news.json is left alone.")
        return False
    return write_if_changed(NEWS_FILE, data)


def conflict_updates(start_day):
    """The dated updates in data/conflicts/ from start_day on. The AI pass
    writes those files; the live layer only reads them."""
    index = read_json(CONFLICTS_DIR / "index.json", {})
    found = []
    for conflict in index.get("conflicts", []):
        data = read_json(CONFLICTS_DIR / conflict.get("file", ""), {})
        for update in data.get("updates", []):
            day = update.get("date", "")
            if day >= start_day and update.get("title"):
                found.append({"conflict": conflict["id"], "date": day, "title": update["title"]})
    found.sort(key=lambda u: (u["date"], u["conflict"]), reverse=True)
    return found


def update_week(settings, items, places, skip_words):
    """Keeps data/news-week.json: the last seven days of located stories.

    Each run adds what the feeds carry now and keeps what earlier runs saw,
    so the week fills in as it goes. Days are counted in the site's time
    zone (settings.json, site.timezone).
    """
    zone = ZoneInfo(settings.get("site", {}).get("timezone") or "UTC")
    today = now_utc().astimezone(zone).date()
    days = [(today - timedelta(days=n)).isoformat() for n in range(WEEK_DAYS)]
    old = read_json(WEEK_FILE, {})
    by_day = {d["date"]: d.get("stories", []) for d in old.get("days", []) if d.get("date") in days}

    for category, f in items:
        if f["published"] is None:
            continue
        day = f["published"].astimezone(zone).date().isoformat()
        if day not in days or any(w in f["title"].lower() for w in skip_words):
            continue
        location = find_place(f["title"], places) or find_place(f["summary"], places) or category.get("location")
        if not location or "lat" not in location:
            continue
        sid = story_id(f["link"])
        listed = by_day.setdefault(day, [])
        if any(s["id"] == sid or same_story_key(s["title"]) == same_story_key(f["title"]) for s in listed):
            continue
        listed.append({
            "id": sid,
            "category": category["id"],
            "title": f["title"],
            "place": location["name"],
            "lat": location["lat"],
            "lon": location["lon"],
            "published_at": iso(f["published"]),
            "url": f["link"],
            "source": f["source"],
        })

    week = []
    for day in days:
        listed = sorted(by_day.get(day, []), key=lambda s: s["published_at"], reverse=True)
        kept, per_category = [], {}
        for story in listed:
            count = per_category.get(story["category"], 0)
            if count < WEEK_PER_CATEGORY:
                kept.append(story)
                per_category[story["category"]] = count + 1
        week.append({"date": day, "stories": kept})

    data = {
        "updated_at": iso(now_utc()),
        "timezone": str(zone),
        "days": week,
        "conflicts": conflict_updates(days[-1]),
    }
    return write_if_changed(WEEK_FILE, data)


# ---------------------------------------------------------------------------
# Local strip: weather, alerts and weekend events
# ---------------------------------------------------------------------------

def nws(url):
    """GET a National Weather Service API URL and return its JSON."""
    return json.loads(fetch(url, accept="application/geo+json"))


def forecast_link(lat, lon):
    """The human forecast page for a spot, on weather.gov."""
    return f"https://forecast.weather.gov/MapClick.php?lat={lat:.4f}&lon={lon:.4f}"


def town_weather(place, previous):
    """Forecast periods and active alerts for one town, from api.weather.gov.

    The NWS needs two steps: /points/lat,lon says which forecast office
    and grid square covers the spot, then that grid square's /forecast has
    the periods. The first answer rarely changes, so it's kept from the
    last run in data/local.json.
    """
    lat, lon = round(place["lat"], 4), round(place["lon"], 4)
    forecast_api = previous.get("forecast_api") if previous.get("lat") == lat and previous.get("lon") == lon else None
    if not forecast_api:
        point = nws(f"{NWS_URL}/points/{lat},{lon}")
        forecast_api = point["properties"]["forecast"]
    forecast = nws(forecast_api)["properties"]
    periods = []
    for period in (forecast.get("periods") or [])[:FORECAST_PERIODS]:
        rain = (period.get("probabilityOfPrecipitation") or {}).get("value")
        periods.append({
            "name": period.get("name"),
            "is_day": bool(period.get("isDaytime")),
            "temp": period.get("temperature"),
            "unit": period.get("temperatureUnit") or "F",
            "short": period.get("shortForecast"),
            "wind": " ".join(x for x in [period.get("windSpeed"), period.get("windDirection")] if x),
            "rain_chance": rain,
        })
    alerts = []
    for feature in nws(f"{NWS_URL}/alerts/active?point={lat},{lon}").get("features") or []:
        props = feature.get("properties") or {}
        if props.get("status") not in (None, "Actual"):
            continue
        alerts.append({
            "id": props.get("id") or feature.get("id"),
            "event": props.get("event"),
            "headline": props.get("headline"),
            "severity": props.get("severity"),
            "ends": props.get("ends") or props.get("expires"),
        })
    return {
        "name": place["name"],
        "lat": lat,
        "lon": lon,
        "forecast_api": forecast_api,
        "link": forecast_link(lat, lon),
        "forecast_updated_at": forecast.get("updated") or forecast.get("generatedAt"),
        "periods": periods,
        "alerts": alerts,
    }


def weekend_events(settings, now):
    """This week's "things to do" guides from the local.events feeds.

    These are articles from local outlets that round up the weekend's
    events, matched by words in the headline (local.events.match). They're
    links to the outlet, not a calendar copied from it.
    """
    config = (settings.get("local") or {}).get("events") or {}
    words = [w.lower() for w in config.get("match") or []]
    oldest = now - timedelta(days=config.get("max_age_days", 7))
    found = []
    for feed in config.get("feeds") or []:
        try:
            stories = read_feed(feed)
        except Exception as error:  # one broken feed shouldn't stop the rest
            print(f"  events feed {feed['name']}: skipped ({error})")
            continue
        for story in stories:
            published = story["published"]
            if published and published < oldest:
                continue
            if words and not any(w in story["title"].lower() for w in words):
                continue
            found.append({
                "title": story["title"],
                "url": story["link"],
                "source": story["source"],
                "area": feed.get("area"),
                "published_at": iso(published) if published else None,
            })
    found.sort(key=lambda e: e["published_at"] or "", reverse=True)
    seen, events = set(), []
    for event in found:
        key = same_story_key(event["title"])
        if key in seen:
            continue
        seen.add(key)
        events.append(event)
    return events[:EVENTS_MAX]


def update_local(settings):
    print("Local strip:")
    now = now_utc()
    previous = read_json(LOCAL_FILE, {})
    old_towns = {t.get("name"): t for t in previous.get("weather") or []}
    towns = []
    for place in settings.get("local_places") or []:
        old = old_towns.get(place["name"], {})
        try:
            towns.append(town_weather(place, old))
        except Exception as error:
            # Keep the last forecast we had rather than an empty box.
            print(f"  weather for {place['name']}: kept the last one ({error})")
            if old:
                towns.append(old)
    local = settings.get("local") or {}
    data = {
        "updated_at": iso(now),
        "weather": towns,
        "roads": local.get("roads") or [],
        "events": weekend_events(settings, now),
    }
    write_if_changed(LOCAL_FILE, data)


# ---------------------------------------------------------------------------
# Markets
# ---------------------------------------------------------------------------

def finnhub(path, key, **params):
    params["token"] = key
    url = f"{FINNHUB_URL}/{path}?{urllib.parse.urlencode(params)}"
    return json.loads(fetch(url))


def update_markets(settings, key):
    print("Markets")
    if not key:
        print("  No FINNHUB_API_KEY set, so prices are skipped this run.")
        return False

    market_settings = settings.get("markets", {})
    ticker = market_settings.get("ticker", [])
    # "watchlist" and "names" are the older way to list symbols. Still read
    # them, so a fork made before the ticker keeps working.
    watchlist = [t["symbol"] for t in ticker] + market_settings.get("watchlist", [])
    names = {**market_settings.get("names", {}), **{t["symbol"]: t["name"] for t in ticker if t.get("name")}}
    max_points = market_settings.get("history_points", 240)

    old = read_json(MARKETS_FILE, {})
    was_sample = old.get("sample", False)
    old_by_symbol = {} if was_sample else {s["symbol"]: s for s in old.get("stocks", [])}

    # Picks can be stocks that aren't in the ticker. Price those too, so the
    # picks tracker on the page can show how they moved.
    pick_symbols = [p["symbol"] for p in read_json(AI_PICKS_FILE, {}).get("picks", []) if p.get("symbol")]
    symbols = list(dict.fromkeys(watchlist + pick_symbols))

    stocks, prices = [], {}
    for symbol in symbols:
        previous = old_by_symbol.get(symbol, {})
        try:
            quote = finnhub("quote", key, symbol=symbol)
        except (urllib.error.URLError, TimeoutError, ValueError) as error:
            print(f"  {symbol}: couldn't get a price ({error})")
            if previous:
                stocks.append(previous)
            continue
        # Finnhub answers an unknown symbol with all zeros.
        if not quote.get("c") or not quote.get("t"):
            print(f"  {symbol}: Finnhub has no price for this symbol")
            continue

        price = round(quote["c"], 2)
        prices[symbol] = price
        quote_at = iso(datetime.fromtimestamp(quote["t"], timezone.utc))

        # Finnhub's free plan gives today's price but no past prices, so each
        # run adds its price to the stored history. When the market is closed
        # the quote time doesn't change, so nothing is added and the chart
        # doesn't fill up with flat lines overnight.
        history = list(previous.get("history", []))
        # history_at holds the time of each price in history. Files from
        # before it existed have no times, so pad the front with None.
        history_at = list(previous.get("history_at", []))[-len(history):] if history else []
        history_at = [None] * (len(history) - len(history_at)) + history_at
        if not history and quote.get("pc"):
            history, history_at = [round(quote["pc"], 2)], [None]  # start from yesterday's close
        if quote_at != previous.get("quote_at"):
            history.append(price)
            history_at.append(quote_at)
        history = history[-max_points:]
        history_at = history_at[-max_points:]

        name = names.get(symbol) or previous.get("name")
        if not name:
            try:
                name = finnhub("stock/profile2", key, symbol=symbol).get("name") or symbol
            except (urllib.error.URLError, TimeoutError, ValueError):
                name = symbol

        stock = {
            "symbol": symbol,
            "name": name,
            "price": price,
            "change": round(quote.get("d") or 0, 2),
            "change_pct": round(quote.get("dp") or 0, 2),
            "quote_at": quote_at,
            "history": history,
            "history_at": history_at,
            # Older AI fields, kept so the file keeps its shape. The AI pass
            # now writes its notes to data/ai/ instead.
            "why_it_moved": previous.get("why_it_moved"),
            "past_mentions": previous.get("past_mentions", []),
        }
        stocks.append(stock)
        print(f"  {symbol}: {price} ({stock['change_pct']:+}%)")
        time.sleep(1.1)  # the free plan allows 60 calls a minute

    if not stocks:
        print("  No prices this run, so data/markets.json is left alone.")
        return False

    data = {
        "updated_at": iso(now_utc()),
        "ai_updated_at": None if was_sample else old.get("ai_updated_at"),
        "summary": "" if was_sample else old.get("summary", ""),
        "stocks": stocks,
        "worth_a_closer_look": [] if was_sample else old.get("worth_a_closer_look", []),
    }
    return write_if_changed(MARKETS_FILE, data)


# ---------------------------------------------------------------------------

def main():
    settings = read_json(SETTINGS_FILE, None)
    if settings is None:
        sys.exit("Couldn't read settings.json")
    update_news(settings)
    try:
        update_local(settings)
    except Exception as error:  # the local strip is extra; never block news or prices
        print(f"Local strip skipped: {error}")
    update_markets(settings, os.environ.get("FINNHUB_API_KEY", "").strip())
    print("Done.")


if __name__ == "__main__":
    main()
