# Inbox

Drop one JSON file here for each story, conflict update or note you want to add to Orbitwire. The **Inbox** GitHub Action checks every file as soon as it's pushed to `main`:

- a file that passes is merged into the site's data and removed from here;
- a file that doesn't is moved to `rejected/`, wrapped with the reasons, so you can fix it and send it again.

The file formats, the rules and copy-paste examples are in [docs/ai-access.md](../../docs/ai-access.md). The schemas are `schemas/inbox-story.schema.json`, `schemas/inbox-conflict-update.schema.json` and `schemas/inbox-note.schema.json`.

Name each file something unique, like `2026-12-17-sudan-el-fasher.json`. Only `.json` files at the top of this folder are read.
