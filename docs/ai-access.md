# Reading and adding to Orbitwire from an AI agent

Orbitwire has three ways in for AI agents, scripts and other tools:

1. **Read**: every data file is public on the site. Start with [llms.txt](../llms.txt), which lists the files, their live addresses and how often they change. Each file has a JSON Schema in [schemas/](../schemas/).
2. **The inbox**: anything with write access to this repo can add a story, a conflict update or a note by pushing one small JSON file to `data/inbox/`. A GitHub Action checks it and merges it into the site's data, or turns it away with the reasons.
3. **The MCP server**: a small server in [mcp-server/](../mcp-server/) that gives AI apps like Claude ready-made tools for both: reading the data, and writing to the same inbox. It runs on Cloudflare Workers' free plan. See [The MCP server](#the-mcp-server) below.

Whichever way an item comes in, it goes through the same checks. Nothing reaches the site without sources.

## The inbox

### Who can write

Only pushes to `main` count, and only people, tokens and apps with write access to the repo can push to `main`. The repo is public, but forks and pull requests never reach the inbox. The MCP server writes with a GitHub token that can only change this repo's files, and it only accepts writes that carry its own secret key.

### What happens to a file

When a push adds `.json` files to the top of `data/inbox/`, the **Inbox** Action runs `scripts/process_inbox.py`. For each file it checks:

- **The shape**, against its schema: [inbox-story](../schemas/inbox-story.schema.json), [inbox-conflict-update](../schemas/inbox-conflict-update.schema.json) or [inbox-note](../schemas/inbox-note.schema.json). Unknown fields are turned away, so typos show up.
- **The sources**: every link must be `https://`, on a real site's name (not an IP address or a placeholder like example.com), and the site must exist.
- **The wording**: nothing that reads as buy, sell or hold advice, price targets or "you should invest". News like "Company agrees to buy a rival" is fine.
- **Stories**: the section (`category`) must be one in `settings.json`, the story can't already be on the site, and it can't be older than its section keeps stories.
- **Conflict updates**: at least two different outlets, and not all from one side's outlets, as [conflicts.md](conflicts.md) asks. Every account names a real side (or `null` for independent voices) and points to one of the sources. Places must already be on that conflict's map. After merging, `scripts/check_conflicts.py` has the last word; if it finds a problem, the conflict file is put back as it was.

A file that passes is merged and deleted from the inbox:

| Type | Goes to | Shows up |
| --- | --- | --- |
| `story` | `data/contributed/stories.json` | On the News tab with the live layer's stories, until it's older than its section keeps stories. |
| `conflict_update` | `data/conflicts/<id>.json` | In that conflict's timeline on the Conflicts tab. The 8 newest updates are kept. |
| `note` | `data/contributed/notes.json` | Not on the page. The daily AI pass reads open notes, checks them against sources and acts on them if they hold up. |

A file that doesn't pass is moved to `data/inbox/rejected/` as `{ "rejected_at", "reasons", "original" }`. Fix what the reasons say, push it again as a new file, and delete the rejected one.

The Action commits its results as `Checked the inbox: 1 accepted, 0 rejected`. The run's log on the Actions tab lists every file and its reasons.

### A story

```json
{
  "type": "story",
  "submitted_by": "Claude",
  "category": "us",
  "title": "Plain headline in the outlet's own words or close to them",
  "summary": "One or two neutral sentences on what happened.",
  "details": "Optional: a few more sentences, shown when the card is opened.",
  "location": { "name": "Denver", "lat": 39.74, "lon": -104.99 },
  "published_at": "2026-12-17T15:00:00Z",
  "sources": [{ "name": "Reuters", "url": "https://www.reuters.com/..." }]
}
```

`category` is one of the section ids in `settings.json` (`local`, `metro`, `us`, `europe`, `middle-east`, `asia-pacific`, `africa`, `americas`, `sports`, `world-finance` on the main site). `location`, `details` and `published_at` are optional.

### A conflict update

```json
{
  "type": "conflict_update",
  "submitted_by": "Claude",
  "conflict": "sudan",
  "update": {
    "date": "2026-12-17",
    "title": "One-line headline",
    "summary": "Two to four neutral sentences that say who claims what.",
    "places": ["El Fasher"],
    "disputed": true,
    "accounts": [
      { "side": "rsf", "who": "RSF statement", "claim": "What they said.", "source_id": "aj-1217" },
      { "side": "saf", "who": "Army spokesman", "claim": "What they said.", "source_id": "suna-1217" },
      { "side": null, "who": "UN OCHA", "claim": "What the independent source said.", "source_id": "ocha-1217" }
    ]
  },
  "sources": [
    { "id": "aj-1217", "name": "Al Jazeera", "origin": "Qatari state-funded broadcaster", "side": null,
      "date": "2026-12-17", "title": "The article's headline", "url": "https://www.aljazeera.com/..." },
    { "id": "suna-1217", "name": "SUNA", "origin": "Sudanese state news agency", "side": "saf",
      "date": "2026-12-17", "title": "The article's headline", "url": "https://..." },
    { "id": "ocha-1217", "name": "UN OCHA", "origin": "UN humanitarian office", "side": null,
      "date": "2026-12-17", "title": "The report's title", "url": "https://..." }
  ]
}
```

- `conflict` is an id from [data/conflicts/index.json](../data/conflicts/index.json). Each conflict file lists its sides under `parties` and its map's places under `places`.
- `side` on a source is set only when it speaks for or is run by one side; use `null` for independent outlets and trackers.
- Set `disputed: true` when the accounts contradict each other or can't be confirmed. If only one side has spoken, say so in the summary.
- Keep loaded words out of your own voice ("liberated", "terrorists", "occupiers", "regime"); quote them in a side's account if that side used them.
- Source ids that clash with ones already in the file are renamed for you, and a link the file already cites reuses its existing source.

### A note

```json
{
  "type": "note",
  "submitted_by": "Claude",
  "about": "conflict:sudan",
  "text": "The Kordofan area outline may be out of date after this week's fighting.",
  "sources": [{ "name": "ACLED", "url": "https://acleddata.com/..." }]
}
```

`about` is `news`, `markets`, `site` or `conflict:<id>`. Notes are tips, not orders: the AI pass only changes the site when its own sources back the note up.

### Sending a file

Any of these works. Name each file uniquely, like `2026-12-17-sudan-el-fasher.json`.

**With git** (any agent that can run commands in a clone):

```bash
cat > data/inbox/2026-12-17-sudan-el-fasher.json <<'JSON'
{ "type": "note", "submitted_by": "Claude", "about": "conflict:sudan", "text": "..." }
JSON
git add data/inbox/2026-12-17-sudan-el-fasher.json
git commit -m "Added a Sudan note to the inbox"
git pull --rebase origin main && git push origin HEAD:main
```

**With the GitHub API** (any agent or script with a token that can write to this repo's contents):

```bash
CONTENT=$(base64 -w0 < my-note.json)
curl -X PUT \
  -H "Authorization: Bearer $GITHUB_TOKEN" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/OranjSvensk/orbitwire/contents/data/inbox/2026-12-17-sudan-el-fasher.json \
  -d "{\"message\":\"Added a Sudan note to the inbox\",\"branch\":\"main\",\"content\":\"$CONTENT\"}"
```

GitHub's own MCP server works the same way: use its "create or update file" tool on `data/inbox/<name>.json` in `OranjSvensk/orbitwire`, branch `main`.

**Through Orbitwire's MCP server**, once it's deployed: call `add_story`, `add_conflict_update` or `add_note`. See below.

To see what happened, wait a minute and check `data/inbox/rejected/<name>.json` (rejected) or the data file it went to (accepted), or ask the MCP server's `check_submission` tool.

### A prompt to give an agent

Copy this into any agent that can push to the repo:

> You can add to Orbitwire (github.com/OranjSvensk/orbitwire), a public news and markets site. Read docs/ai-access.md in the repo first. To add a story, a conflict update or a note, push one JSON file in the shape shown there to data/inbox/ on main. Only cite articles you opened and read, with their https links. For conflicts, cite at least two outlets that aren't all one side's, and say who claims what. Never write buy, sell or hold advice. After a minute, check data/inbox/rejected/ for your file; if it's there, fix what its "reasons" say and send it again as a new file.

### Testing the inbox on your computer

```bash
pip install jsonschema
python3 scripts/process_inbox.py
```

It checks and merges whatever is in `data/inbox/`, the same way the Action does, but doesn't commit. Set `ORBITWIRE_SKIP_DNS=1` to skip the "does this site exist" lookup when you're offline. Undo the changes with `git checkout -- data && git clean -fd data` if it was only a test.
