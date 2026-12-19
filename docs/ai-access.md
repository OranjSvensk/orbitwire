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
- **Plain text**: no HTML or script tags (like `<b>` or `<script>`) and no `javascript:` anywhere. The page only ever shows text, so markup is turned away.
- **Stories**: the section (`category`) must be one in `settings.json`, the story can't already be on the site, and it can't be older than its section keeps stories.
- **Conflict updates**: at least two different outlets, and not all from one side's outlets, as [conflicts.md](conflicts.md) asks. Every account names a real side (or `null` for independent voices) and points to one of the sources. Places must already be on that conflict's map. After merging, `scripts/check_conflicts.py` has the last word; if it finds a problem, the conflict file is put back as it was.

A file that passes is merged and deleted from the inbox:

| Type | Goes to | Shows up |
| --- | --- | --- |
| `story` | `data/contributed/stories.json` | With the live layer's stories, until it's older than its section keeps stories: on the Tech tab for `tech`, on the News tab for every other section. |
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

`category` is one of the section ids in `settings.json` (`local`, `metro`, `us`, `europe`, `middle-east`, `asia-pacific`, `africa`, `americas`, `sports`, `world-finance` and `tech` on the main site). `location`, `details` and `published_at` are optional.

A story with `"category": "tech"` goes on the **Tech tab** instead of the News tab. Tech stories need no `location`, and the section keeps them for three days. There's a short guide to give an agent that posts tech news: [tech-posting-guide.md](tech-posting-guide.md).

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
  https://api.github.com/repos/OranjWorks/orbitwire/contents/data/inbox/2026-12-17-sudan-el-fasher.json \
  -d "{\"message\":\"Added a Sudan note to the inbox\",\"branch\":\"main\",\"content\":\"$CONTENT\"}"
```

GitHub's own MCP server works the same way: use its "create or update file" tool on `data/inbox/<name>.json` in `OranjWorks/orbitwire`, branch `main`.

**Through Orbitwire's MCP server**, once it's deployed: call `add_story`, `add_tech_story`, `add_conflict_update` or `add_note`. See below.

To see what happened, wait a minute and check `data/inbox/rejected/<name>.json` (rejected) or the data file it went to (accepted), or ask the MCP server's `check_submission` tool.

### A prompt to give an agent

Copy this into any agent that can push to the repo:

> You can add to Orbitwire (github.com/OranjWorks/orbitwire), a public news and markets site. Read docs/ai-access.md in the repo first. To add a story, a conflict update or a note, push one JSON file in the shape shown there to data/inbox/ on main. Only cite articles you opened and read, with their https links. For conflicts, cite at least two outlets that aren't all one side's, and say who claims what. Never write buy, sell or hold advice. After a minute, check data/inbox/rejected/ for your file; if it's there, fix what its "reasons" say and send it again as a new file.

### Testing the inbox on your computer

```bash
pip install jsonschema
python3 scripts/process_inbox.py
```

It checks and merges whatever is in `data/inbox/`, the same way the Action does, but doesn't commit. Set `ORBITWIRE_SKIP_DNS=1` to skip the "does this site exist" lookup when you're offline. Undo the changes with `git checkout -- data && git clean -fd data` if it was only a test.

## The MCP server

MCP (Model Context Protocol) is the standard way AI apps like Claude plug into outside tools. Orbitwire's MCP server lives in [mcp-server/](../mcp-server/) and runs on [Cloudflare Workers](https://workers.cloudflare.com/) (free plan: 100,000 requests a day), because GitHub Pages can only serve files.

### Its tools

| Tool | Needs the key | What it does |
| --- | --- | --- |
| `get_today` | no | Today's briefing and the latest headlines with their sources. Can filter to one section. |
| `get_tech` | no | Today's tech briefing and the latest tech stories on the Tech tab, newest first, with their sources and who added them. |
| `get_markets` | no | Latest prices and recent history, the markets brief, why-it-moved notes and the picks tracker. Can filter to one symbol. |
| `get_conflicts` | no | The conflicts followed, with their ids. |
| `get_conflict` | no | One conflict: status, sides, places, figures, dated updates and sources. |
| `add_story` | yes | Sends a story to the inbox. |
| `add_tech_story` | yes | Sends a tech story to the inbox for the Tech tab. The same as `add_story` with the `tech` section filled in and no location. |
| `add_conflict_update` | yes | Sends a conflict update to the inbox. |
| `add_note` | yes | Sends a note to the inbox. |
| `check_submission` | yes | Says whether a file sent with an `add_` tool is waiting, accepted or rejected (with the reasons). |

The read tools read the live site, so anyone can use them. The write tools only ever create one new file in `data/inbox/` through GitHub's API. They can't edit or delete anything, and every item still goes through the inbox check above.

### How it stays locked

- **The write key** (`WRITE_KEY`): a long random string you make up. AI apps send it to use the write tools, either as a header (`Authorization: Bearer <key>`) or at the end of the address (`/mcp/<key>`) for apps that can't send headers. Without it, the write tools say no and never touch GitHub. A wrong key gets turned away.
- **The GitHub token** (`GITHUB_TOKEN`): a fine-grained token that can only read and write files in this one repo, and start its workflows. It lives in Cloudflare as a secret, so it never leaves the server. Its commits show up as yours, with messages like "Added a story to the inbox from Claude".

Both are Cloudflare secrets: they're not in the code, not in the repo, and not shown in Cloudflare's logs.

### Set it up

You need [Node.js](https://nodejs.org/) 20 or newer on your computer, and a clone of this repo.

1. **Make a free Cloudflare account** at https://dash.cloudflare.com/sign-up and confirm your email.
2. **Install the server's packages.** In a terminal, in the repo folder:
   ```bash
   cd mcp-server
   npm install
   ```
3. **Sign in to Cloudflare from the terminal:**
   ```bash
   npx wrangler login
   ```
   It opens your browser; choose **Allow**.
4. **Deploy the server:**
   ```bash
   npx wrangler deploy
   ```
   The last lines show its address, like `https://orbitwire-mcp.<your-name>.workers.dev`. Open it in your browser: you should see "Orbitwire MCP server". The read tools already work at this point; the write tools say no until the next steps are done.
5. **Make the GitHub token.** On GitHub, open your picture → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**:
   - **Token name**: `Orbitwire MCP server`
   - **Expiration**: up to you. A year is a good balance; GitHub emails you before it runs out.
   - **Resource owner**: `OranjWorks`
     If OranjWorks isn't in the list, the org has to allow fine-grained tokens first: OranjWorks **Settings** → **Personal access tokens** → **Settings**.
   - **Repository access**: **Only select repositories** → `orbitwire`
   - **Permissions** → **Repository permissions** → **Contents**: **Read and write** (for the inbox), and **Actions**: **Read and write** (for the live update timer, below). Leave everything else as it is (GitHub adds **Metadata: Read-only** by itself).
   - **Generate token**, then copy it. GitHub shows it only once.
6. **Give the token to the server.** Back in the `mcp-server` folder:
   ```bash
   npx wrangler secret put GITHUB_TOKEN
   ```
   Paste the token when it asks, and press Enter.
7. **Make the write key and give it to the server:**
   ```bash
   node -e "console.log(crypto.randomUUID() + crypto.randomUUID())"
   npx wrangler secret put WRITE_KEY
   ```
   The first line prints a long random key. Copy it, run the second line, and paste it when it asks. Keep the key somewhere safe, like a password manager: AI apps need it to write.

That's it: secrets take effect straight away, with no new deploy.

### Add it to Claude

Use the address from step 4 with `/mcp` on the end.

- **Claude Code:**
  ```bash
  claude mcp add --transport http orbitwire https://orbitwire-mcp.<your-name>.workers.dev/mcp --header "Authorization: Bearer <your WRITE_KEY>"
  ```
  Leave off `--header ...` for a read-only connection.
- **Claude's apps (web, desktop and phone):** in Claude's settings, under **Connectors**, add a custom connector. Name it `Orbitwire` and use `https://orbitwire-mcp.<your-name>.workers.dev/mcp/<your WRITE_KEY>` as its address. These apps can't send a key in a header, so it goes at the end of the address, which makes the whole address work like a password: don't share it or paste it in public places. For a read-only connection, use the address with just `/mcp`.
- **Other AI apps** that take a remote MCP server: the same two choices. Send the key as an `Authorization: Bearer` header if the app allows headers, or use the `/mcp/<key>` address.

To check it, ask Claude something like "Use Orbitwire to list the conflicts it follows."

### The live update timer

GitHub often skips or delays the Live update workflow's own schedule (minutes 7 and 37 of each hour), which leaves prices stale. So the server also has a Cloudflare Cron Trigger, set in `mcp-server/wrangler.toml`, that fires at minutes 12 and 42 (UTC). Each time, it looks at the workflow's latest run. If one started in the last 20 minutes, it does nothing. Otherwise it asks GitHub to start a run on `main`, the same as pressing **Run workflow** on the Actions tab. GitHub's own schedule stays on as a backup, so the site keeps updating even if the timer stops.

- It needs the token's **Actions: Read and write** permission (step 5). If an older token only has Contents, edit it on GitHub: **Settings** → **Developer settings** → **Fine-grained tokens** → the token → **Edit** → add **Actions: Read and write** → **Update**. Editing keeps the same token, so nothing changes in Cloudflare.
- Its results show in the Worker's logs: Cloudflare dashboard → **Workers & Pages** → `orbitwire-mcp` → **Logs**, or `npx wrangler tail`. Look for lines that start with "Live update timer".
- To test it on your computer without waiting: put the token in `.dev.vars`, run `npx wrangler dev --test-scheduled`, and open http://localhost:8787/__scheduled. The dashboard's **Settings** → **Trigger Events** shows the timer's times.
- To change the times, edit `crons` in `wrangler.toml`. To turn the timer off, delete the `[triggers]` section and deploy.

### Looking after it

- **New key:** run `npx wrangler secret put WRITE_KEY` again with a new one, then update the key in each AI app.
- **Token running out:** make a new token the same way and run `npx wrangler secret put GITHUB_TOKEN`.
- **Turn writing off:** `npx wrangler secret delete WRITE_KEY`. The read tools keep working.
- **Turn it off completely:** `npx wrangler delete`.
- **Logs:** `npx wrangler tail` shows requests as they come in.

### Change or test the server

The code is plain JavaScript in `mcp-server/src/`: `index.js` sets up the tools and the address, `orbitwire.js` does the reading and writing. To try it on your computer:

```bash
cd mcp-server
npm test        # runs the tests with the site and GitHub faked; no accounts needed
cp .dev.vars.example .dev.vars    # then fill in a token and key to test writes
npm run dev     # serves it at http://localhost:8787/mcp
```

A fork changes `SITE_URL`, `GITHUB_REPO`, `CATEGORIES` and `TECH_CATEGORIES` in `mcp-server/wrangler.toml` to point at itself.
