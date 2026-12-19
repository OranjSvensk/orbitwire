#!/usr/bin/env python3
"""Check and merge the files waiting in data/inbox/.

Anyone with write access to the repo (a person, an AI agent, the MCP
server in mcp-server/) can drop one JSON file per item in data/inbox/:
a story, a conflict update or a note. The "Inbox" GitHub Action runs this
script on every push that adds one. For each file it:

1. checks it against its schema in schemas/ (inbox-story, inbox-conflict-
   update or inbox-note),
2. checks the sources: real https links to sites that exist, and for
   conflicts at least two outlets that aren't all one side's,
3. checks the wording: no buy, sell or hold advice, and no HTML or
   script tags (the page shows text only),
4. merges an accepted item into its data file and removes the inbox file,
   or moves a rejected file to data/inbox/rejected/ with the reasons.

Run it from the repo root:

    pip install jsonschema
    python3 scripts/process_inbox.py

It prints one line per file. It only changes files; committing is left to
the Action. Set ORBITWIRE_SKIP_DNS=1 to skip the "does this site exist"
lookup, for testing without a network.
"""

import hashlib
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parent.parent
INBOX = ROOT / "data" / "inbox"
REJECTED = INBOX / "rejected"
CONTRIBUTED = ROOT / "data" / "contributed"
STORIES = CONTRIBUTED / "stories.json"
NOTES = CONTRIBUTED / "notes.json"
CONFLICTS = ROOT / "data" / "conflicts"

MAX_STORIES = 60
MAX_NOTES = 100
MAX_UPDATES = 8  # per conflict, as docs/conflicts.md asks

SCHEMAS = {"story": "inbox-story", "conflict_update": "inbox-conflict-update", "note": "inbox-note"}

# Placeholder or private addresses never count as a real source.
FAKE_HOSTS = re.compile(r"(^|\.)(example\.(com|org|net)|localhost|invalid|test|local)$")

# Advice wording. Orbitwire is for learning, so none of this gets in.
# These look for advice aimed at the reader, not news like "agreed to buy".
ADVICE = [
    r"\b(you|we|investors|readers|everyone) (should|must|need to|ought to) (buy|sell|hold|short|invest|get out)",
    r"\b(strong )?(buy|sell|hold) (rating|signal|call|recommendation|now)\b",
    r"\b(time|good time|great time) to (buy|sell|load up|get in|get out)\b",
    r"\bbuy the dip\b",
    r"\bload(ing)? up on\b",
    r"\bprice target\b",
    r"\b(guaranteed|can't lose|cannot lose|sure thing|to the moon)\b",
    r"\b(i|we) (recommend|suggest|advise) (buying|selling|holding|shorting)\b",
    r"\bnot financial advice\b",
]


def now():
    return datetime.now(timezone.utc).replace(microsecond=0)


def iso(moment):
    return moment.isoformat().replace("+00:00", "Z")


def read_json(path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return fallback


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def local_today(settings):
    zone = (settings.get("site") or {}).get("timezone") or "UTC"
    return datetime.now(ZoneInfo(zone)).date().isoformat()


# ---------- checks shared by every kind of item ----------

def schema_problems(kind, item):
    schema = json.loads((ROOT / "schemas" / f"{SCHEMAS[kind]}.schema.json").read_text(encoding="utf-8"))
    out = []
    for error in Draft202012Validator(schema, format_checker=FormatChecker()).iter_errors(item):
        where = "/".join(str(p) for p in error.absolute_path) or "the file"
        out.append(f"{where}: {error.message}")
    return out


def url_problem(url):
    """Returns a reason the link isn't a real https link, or None."""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        return f"{url} isn't an https link"
    if not host or "." not in host or FAKE_HOSTS.search(host):
        return f"{url} isn't a real site's address"
    try:
        ipaddress.ip_address(host)
        return f"{url} uses a bare IP address, not a site's name"
    except ValueError:
        pass
    if parsed.username or parsed.password:
        return f"{url} has a user name or password in it"
    if os.environ.get("ORBITWIRE_SKIP_DNS") != "1":
        try:
            socket.getaddrinfo(host, 443)
        except OSError:
            return f"{url}: the site {host} doesn't exist"
    return None


def all_text(value):
    """Every piece of text in an item, so the wording check sees all of it."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, inner in value.items():
            if key not in ("url", "id", "source_id", "type"):
                yield from all_text(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from all_text(inner)


def advice_problems(item):
    out = []
    for text in all_text(item):
        for pattern in ADVICE:
            match = re.search(pattern, text, re.IGNORECASE)
            if match:
                out.append(f'"{match.group(0)}" reads as investment advice; Orbitwire never says to buy, sell or hold')
    return sorted(set(out))


# Anything that looks like an HTML tag, comment or script, like <b>, </p>,
# <!-- or <script>. The page always shows plain text, so a tag would only
# show up as stray symbols; turning it away keeps submissions plain.
MARKUP = re.compile(r"<\s*[a-zA-Z/!?][^>]*>|javascript:", re.IGNORECASE)


def markup_problems(item):
    out = []
    for text in all_text(item):
        match = MARKUP.search(text)
        if match:
            out.append(f'"{match.group(0)[:40]}" looks like HTML or script; send plain text only')
    return sorted(set(out))


def source_problems(sources):
    return [p for p in (url_problem(s["url"]) for s in sources) if p]


# ---------- stories ----------

def story_id(item):
    key = (item["title"].strip().lower() + "|" + item["sources"][0]["url"]).encode("utf-8")
    return "sub-" + hashlib.sha1(key).hexdigest()[:12]


def check_story(item, ctx):
    problems = []
    categories = [c["id"] for c in ctx["settings"].get("news", {}).get("categories", [])]
    if item["category"] not in categories:
        problems.append(f'category "{item["category"]}" isn\'t one of {", ".join(categories)}')
    if item.get("published_at"):
        try:
            when = datetime.fromisoformat(item["published_at"].replace("Z", "+00:00"))
        except ValueError:
            return problems + ["published_at should look like 2026-12-17T15:00:00Z"]
        if when.tzinfo is None:
            problems.append("published_at needs a time zone, like 2026-12-17T15:00:00Z")
        elif when > now() + timedelta(hours=1):
            problems.append("published_at is in the future")
        elif when < now() - timedelta(hours=max_age_hours(ctx["settings"], item["category"])):
            problems.append("the story is older than this section keeps stories, so it would never show")
    urls = {s["url"] for s in item["sources"]}
    known = ctx["stories"]["stories"] + read_json(ROOT / "data" / "news.json", {}).get("stories", [])
    for story in known:
        if story["title"].strip().lower() == item["title"].strip().lower() or urls & {s.get("url") for s in story.get("sources", [])}:
            problems.append(f'this story is already on the site ("{story["title"]}")')
            break
    return problems


def max_age_hours(settings, category):
    news = settings.get("news", {})
    for c in news.get("categories", []):
        if c["id"] == category and c.get("max_age_hours"):
            return c["max_age_hours"]
    return news.get("max_age_hours", 48)


def merge_story(item, ctx):
    added = now()
    story = {
        "id": story_id(item),
        "category": item["category"],
        "title": item["title"].strip(),
        "summary": item["summary"].strip(),
        "details": (item.get("details") or "").strip() or None,
        "location": item.get("location"),
        "published_at": item.get("published_at") or iso(added),
        "sources": item["sources"],
        "contributed_by": item["submitted_by"],
        "added_at": iso(added),
    }
    ctx["stories"]["stories"].insert(0, story)
    ctx["changed"].add("stories")
    return f'story "{story["title"]}"'


def prune_stories(ctx):
    """Drops stories older than their section keeps them, and keeps the newest few."""
    keep = []
    for story in ctx["stories"]["stories"]:
        when = datetime.fromisoformat(story["published_at"].replace("Z", "+00:00"))
        if when >= now() - timedelta(hours=max_age_hours(ctx["settings"], story["category"])):
            keep.append(story)
    keep = keep[:MAX_STORIES]
    if keep != ctx["stories"]["stories"]:
        ctx["stories"]["stories"] = keep
        ctx["changed"].add("stories")


# ---------- conflict updates ----------

def load_conflict(cid):
    index = read_json(CONFLICTS / "index.json", {"conflicts": []})
    entry = next((c for c in index["conflicts"] if c["id"] == cid), None)
    if not entry:
        return None, None, [c["id"] for c in index["conflicts"]]
    path = CONFLICTS / entry.get("file", f"{cid}.json")
    return path, read_json(path, None), None


def check_conflict_update(item, ctx):
    path, conflict, known = load_conflict(item["conflict"])
    if conflict is None:
        return [f'conflict "{item["conflict"]}" isn\'t followed; pick one of {", ".join(known or [])}']
    problems = []
    parties = {p["id"] for p in conflict.get("parties", [])}
    places = {p["name"] for p in conflict.get("places", [])}
    sources = item["sources"]
    ids = [s["id"] for s in sources]
    if len(ids) != len(set(ids)):
        problems.append("two sources share the same id")
    for s in sources:
        if s.get("side") and s["side"] not in parties:
            problems.append(f'source "{s["id"]}" has side "{s["side"]}"; sides are {", ".join(sorted(parties))} (or null for independent)')
    outlets = {s["name"].strip().lower() for s in sources}
    if len(outlets) < 2:
        problems.append("conflict updates need at least two different outlets, not one")
    sides = {s.get("side") for s in sources}
    if len(sides) == 1 and None not in sides:
        problems.append("every source speaks for one side; add an independent source or one from another side")
    for a in item["update"]["accounts"]:
        if a["side"] and a["side"] not in parties:
            problems.append(f'account by "{a["who"]}" has side "{a["side"]}"; sides are {", ".join(sorted(parties))} (or null)')
        if a["source_id"] not in ids:
            problems.append(f'account by "{a["who"]}" points to source "{a["source_id"]}", which isn\'t in sources')
    for name in item["update"].get("places", []):
        if name not in places:
            problems.append(f'place "{name}" isn\'t on this conflict\'s map; use one of: {", ".join(sorted(places))}')
    if item["update"]["date"] > local_today(ctx["settings"]):
        problems.append("the update's date is in the future")
    for existing in conflict.get("updates", []):
        if existing.get("title", "").strip().lower() == item["update"]["title"].strip().lower():
            problems.append("this conflict already has an update with that title")
    return problems


def merge_conflict_update(item, ctx):
    path, conflict, _ = load_conflict(item["conflict"])
    original = path.read_text(encoding="utf-8")

    # Reuse a source the file already lists for the same link; otherwise
    # add it, renaming the id if it's already taken.
    by_url = {s.get("url"): s["id"] for s in conflict["sources"] if s.get("url")}
    taken = {s["id"] for s in conflict["sources"]}
    rename = {}
    for s in item["sources"]:
        if s["url"] in by_url:
            rename[s["id"]] = by_url[s["url"]]
            continue
        new_id, n = s["id"], 2
        while new_id in taken:
            new_id, n = f'{s["id"]}-{n}', n + 1
        taken.add(new_id)
        rename[s["id"]] = new_id
        source = {k: v for k, v in s.items() if k != "side" or v}
        source["id"] = new_id
        conflict["sources"].append(source)
        by_url[s["url"]] = new_id

    u = item["update"]
    update = {
        "date": u["date"],
        "title": u["title"].strip(),
        "summary": u["summary"].strip(),
        "places": u.get("places", []),
        "disputed": u["disputed"],
        "accounts": [{**a, "source_id": rename[a["source_id"]]} for a in u["accounts"]],
        "source_ids": sorted({rename[s["id"]] for s in item["sources"]}),
        "contributed_by": item["submitted_by"],
    }
    conflict["updates"].insert(0, update)
    conflict["updates"].sort(key=lambda x: x.get("date", ""), reverse=True)
    conflict["updates"] = conflict["updates"][:MAX_UPDATES]
    conflict["as_of"] = max(conflict.get("as_of", ""), u["date"])
    drop_unused_sources(conflict)
    write_json(path, conflict)

    # The page's own checker has the last word. If it finds a problem,
    # put the file back as it was and reject the item.
    result = subprocess.run([sys.executable, str(ROOT / "scripts" / "check_conflicts.py")], capture_output=True, text=True)
    if result.returncode != 0:
        path.write_text(original, encoding="utf-8")
        lines = [line.strip(" -") for line in result.stdout.splitlines() if line.strip().startswith("- ")]
        raise Rejected([f"after merging, check_conflicts.py found: {line}" for line in lines] or ["check_conflicts.py failed"])
    ctx["changed"].add("conflicts")
    return f'update "{update["title"]}" for {item["conflict"]}'


def drop_unused_sources(conflict):
    used = set()
    for group in ("areas", "places"):
        for thing in conflict.get(group, []):
            used.update(thing.get("source_ids", []))
    for fig in conflict.get("figures", []):
        if fig.get("source_id"):
            used.add(fig["source_id"])
    for u in conflict.get("updates", []):
        used.update(u.get("source_ids", []))
        used.update(a["source_id"] for a in u.get("accounts", []) if a.get("source_id"))
    conflict["sources"] = [s for s in conflict["sources"] if s["id"] in used]


def touch_conflict_index(ctx):
    # Only the "updated" date changes, so the file keeps its own layout.
    path = CONFLICTS / "index.json"
    index = read_json(path, None)
    if index is None:
        return
    today = local_today(ctx["settings"])
    if index.get("updated", "") >= today:
        return
    text = path.read_text(encoding="utf-8")
    text, count = re.subn(r'("updated"\s*:\s*)"[^"]*"', rf'\g<1>"{today}"', text, count=1)
    if count:
        path.write_text(text, encoding="utf-8")


# ---------- notes ----------

def check_note(item, ctx):
    about = item["about"]
    if about.startswith("conflict:"):
        _, conflict, known = load_conflict(about.split(":", 1)[1])
        if conflict is None:
            return [f'"{about}" names a conflict that isn\'t followed; pick one of {", ".join(known or [])}']
    return []


def merge_note(item, ctx):
    added = now()
    note = {
        "id": "note-" + hashlib.sha1((item["text"] + iso(added)).encode("utf-8")).hexdigest()[:10],
        "about": item["about"],
        "text": item["text"].strip(),
        "sources": item.get("sources", []),
        "contributed_by": item["submitted_by"],
        "added_at": iso(added),
        "status": "open",
    }
    ctx["notes"]["notes"].insert(0, note)
    ctx["notes"]["notes"] = ctx["notes"]["notes"][:MAX_NOTES]
    ctx["changed"].add("notes")
    return f"note about {item['about']}"


# ---------- the run ----------

class Rejected(Exception):
    def __init__(self, reasons):
        super().__init__("; ".join(reasons))
        self.reasons = reasons


CHECKS = {"story": check_story, "conflict_update": check_conflict_update, "note": check_note}
MERGES = {"story": merge_story, "conflict_update": merge_conflict_update, "note": merge_note}


def handle(path, ctx):
    try:
        raw = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raise Rejected(["the file isn't UTF-8 text"])
    if len(raw) > 30_000:
        raise Rejected(["the file is too big; one item per file, under 30 KB"])
    try:
        item = json.loads(raw)
    except json.JSONDecodeError as error:
        raise Rejected([f"isn't valid JSON ({error})"])
    if not isinstance(item, dict) or item.get("type") not in SCHEMAS:
        raise Rejected(['"type" must be "story", "conflict_update" or "note"'])
    kind = item["type"]
    problems = schema_problems(kind, item)
    if problems:
        raise Rejected(problems)
    problems = source_problems(item.get("sources", [])) + markup_problems(item) + advice_problems(item) + CHECKS[kind](item, ctx)
    if problems:
        raise Rejected(problems)
    return MERGES[kind](item, ctx)


def reject(path, reasons):
    REJECTED.mkdir(parents=True, exist_ok=True)
    raw = path.read_text(encoding="utf-8", errors="replace")
    try:
        original = json.loads(raw)
    except json.JSONDecodeError:
        original = raw
    target = REJECTED / path.name
    if target.exists():
        target = REJECTED / f"{path.stem}-{now().strftime('%Y%m%d%H%M%S')}.json"
    write_json(target, {"rejected_at": iso(now()), "reasons": reasons, "original": original})
    path.unlink()


def main():
    settings = read_json(ROOT / "settings.json", {})
    ctx = {
        "settings": settings,
        "stories": read_json(STORIES, {"stories": []}),
        "notes": read_json(NOTES, {"notes": []}),
        "changed": set(),
    }
    files = sorted(p for p in INBOX.glob("*.json") if p.is_file())
    accepted = rejected = 0
    for path in files:
        try:
            what = handle(path, ctx)
        except Rejected as error:
            reject(path, error.reasons)
            rejected += 1
            print(f"Rejected {path.name}:")
            for reason in error.reasons:
                print(f"  - {reason}")
            continue
        path.unlink()
        accepted += 1
        print(f"Accepted {path.name}: {what}")

    prune_stories(ctx)
    if "stories" in ctx["changed"]:
        ctx["stories"]["updated_at"] = iso(now())
        write_json(STORIES, ctx["stories"])
    if "notes" in ctx["changed"]:
        ctx["notes"]["updated_at"] = iso(now())
        write_json(NOTES, ctx["notes"])
    if "conflicts" in ctx["changed"]:
        touch_conflict_index(ctx)
    print(f"{len(files)} inbox files: {accepted} accepted, {rejected} rejected.")
    # Writes a one-line summary the Action uses as its commit message.
    summary = os.environ.get("INBOX_SUMMARY_FILE")
    if summary:
        Path(summary).write_text(f"{accepted} accepted, {rejected} rejected", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
