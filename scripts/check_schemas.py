#!/usr/bin/env python3
"""Check Orbitwire's data files against the JSON Schemas in schemas/.

Run it from the repo root:

    pip install jsonschema
    python3 scripts/check_schemas.py

It prints every problem it finds and exits with 1 if there are any. A file
that doesn't exist yet is skipped, since a fresh fork may not have it.
"""

import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parent.parent

# Each schema and the files it describes. A "*" matches any name.
FILES = {
    "settings": ["settings.json"],
    "news": ["data/news.json"],
    "news-week": ["data/news-week.json"],
    "local": ["data/local.json"],
    "markets": ["data/markets.json"],
    "ai-today": ["data/ai/today.json", "data/archive/*/ai.json"],
    "ai-picks": ["data/ai/picks.json"],
    "archive-index": ["data/archive/index.json"],
    "weekly-report": ["data/archive/weekly/*.json"],
    "conflicts-index": ["data/conflicts/index.json"],
    "contributed-stories": ["data/contributed/stories.json"],
    "contributed-notes": ["data/contributed/notes.json"],
}


def conflict_files():
    try:
        index = json.loads((ROOT / "data/conflicts/index.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    return [f"data/conflicts/{c['file']}" for c in index.get("conflicts", [])]


def validator(name):
    schema = json.loads((ROOT / "schemas" / f"{name}.schema.json").read_text(encoding="utf-8"))
    return Draft202012Validator(schema, format_checker=FormatChecker())


def check(name, paths, problems):
    if not (ROOT / "schemas" / f"{name}.schema.json").exists():
        return 0
    check_with = validator(name)
    count = 0
    for pattern in paths:
        for path in sorted(ROOT.glob(pattern)):
            count += 1
            rel = path.relative_to(ROOT)
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except json.JSONDecodeError as error:
                problems.append(f"{rel}: isn't valid JSON ({error})")
                continue
            for error in check_with.iter_errors(data):
                where = "/".join(str(p) for p in error.absolute_path) or "(top)"
                problems.append(f"{rel} at {where}: {error.message}")
    return count


def main():
    problems = []
    files = {**FILES, "conflict": conflict_files()}
    count = sum(check(name, paths, problems) for name, paths in files.items())
    for problem in problems:
        print(problem)
    print(f"Checked {count} files: {'no problems' if not problems else f'{len(problems)} problems'}.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
