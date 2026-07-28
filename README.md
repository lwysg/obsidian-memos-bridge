# Memos Bridge — Obsidian ↔ usememos two-way sync

Two-way sync between Obsidian and a self-hosted [usememos](https://github.com/usememos/memos) instance.
Each memo becomes a real `.md` file in your vault — fully editable, linkable, and searchable.

> **Status:** v0.1.0 MVP. Single-user PAT auth, bidirectional sync, side-panel UI placeholder.
> Derived from [RyoJerryYu/obsidian-memos-sync](https://github.com/RyoJerryYu/obsidian-memos-sync)
> but rewritten from scratch: REST API (no gRPC/protobuf), per-memo `.md` files (no Daily Notes dependency),
> and bidirectional sync (vs the upstream's one-way pull).

## Features

- 🔄 **Two-way sync** — push local edits, pull remote changes, with conflict detection
- 📝 **Real Markdown files** — each memo is a `.md` file with YAML frontmatter; works with every Obsidian plugin
- 🖼️ **Attachments** — images/files flow both directions
- 🎛️ **Side-panel view** — see your memos at a glance
- ⌨️ **Quick capture** — `Ctrl/Cmd+P → "Memos Bridge: Quick capture"`
- 🪶 **Lightweight** — 14 npm packages total (no protobuf / gRPC runtime)
- 🌐 **No CORS headaches** — uses Obsidian's `requestUrl` (Electron) which bypasses browser CORS

## Quick start

1. **Install** the plugin (BRAT for now, or manual sideload: copy `main.js`, `manifest.json`, `styles.css` to `.obsidian/plugins/memos-bridge/`).
2. Open **Settings → Community plugins → Memos Bridge**.
3. Set:
   - **Memos API URL** — e.g. `https://memos.example.com` (no trailing `/api/v1`)
   - **Access token** — from your memos web UI: **Settings → My Access Tokens → Generate**
4. Click **Test connection**. You should see `✓ Connected as <your-username>`.
5. Run **Memos Bridge: Sync now** from the command palette.

## How it works

### File layout

```
<vault>/Memos/
  2026/
    07/
      2026-07-28T13-42-15Z__abc123def.md
      2026-07-28T14-01-02Z__def456ghi.md
  .attachments/
    memos_abc123def_pic.png
```

Each file's basename is `<ISO timestamp>__<memo short-id>.md`. The double underscore avoids
ambiguity with the `-` inside ISO timestamps.

### Frontmatter schema

```yaml
---
memos: memos/abc123def          # canonical remote identifier
created: 2026-07-28T13:42:15Z    # from server
updated: 2026-07-28T13:42:15Z    # from server
visibility: PRIVATE               # PRIVATE | PROTECTED | PUBLIC
state: NORMAL                     # NORMAL | ARCHIVED
pinned: false
tags:
  - work
  - urgent
synced_at: 2026-07-28T14:00:00Z  # when we last successfully synced
local_change: false               # true => next sync will push
---

This is the memo body. Edit freely.
```

### Sync algorithm

1. Pull all remote memos (paginated).
2. Scan all `.md` files under `Memos/` for local memos.
3. Union by `name`:
   - **only remote** → write `.md` file (pull)
   - **only local + `local_change: true`** → POST to remote (push-create), then rename file to match server-assigned ID
   - **both + `local_change: true`** → PATCH remote; if remote `updateTime` > `synced_at`, conflict — backup local to `.conflict-<ts>.bak` and pull remote (default; configurable)
   - **both + remote content differs** → pull (remote wins)
   - **both unchanged** → skip

## Commands

- `Memos Bridge: Sync now` — bidirectional sync
- `Memos Bridge: Force pull all from remote` — re-pull everything
- `Memos Bridge: Force push all local changes` — push every local edit
- `Memos Bridge: Quick capture` — popup prompt, creates memo
- `Memos Bridge: Open Memos view` — open side panel
- `Memos Bridge: Archive current memo` — archive (set state=ARCHIVED on remote)

## Settings

| Setting | Default | Notes |
|---|---|---|
| Memos API URL | `https://usememos.com` | no trailing `/api/v1` |
| Access token | (empty) | PAT recommended (`memos_pat_…`) |
| Sync folder | `Memos` | vault-relative |
| Attachment folder | `Memos/.attachments` | vault-relative |
| Sync interval | 300 s | 0 disables background sync |
| Sync on startup | true | |
| Default visibility | PRIVATE | for quick capture |
| Conflict strategy | remote_wins | `local_wins` / `manual` |
| Delete local when remote deletes | false | safer default |

## Development

```bash
npm install        # 14 packages — installs in seconds
npm run dev        # esbuild watch mode
npm run build      # type-check + production bundle
npm test           # smoke tests for frontmatter + layout
```

Tested with Node 20+, TypeScript 5.3+, esbuild 0.20+, Obsidian API 1.4+.

## Verified against usememos

- 0.22.x (proto v0.22)
- 0.24.x (proto v0.24)
- 0.25.x
- 0.29.x (current)

The REST endpoints used:
- `POST /api/v1/auth/signin` (optional, for username/password)
- `GET  /api/v1/auth/me`
- `GET  /api/v1/memos` (list with filter/orderBy/pageToken/pageSize)
- `GET  /api/v1/{name}` (single memo)
- `POST /api/v1/memos` (create, **flat body** — not nested under `memo`)
- `PATCH /api/v1/{name}` (update, flat body)
- `DELETE /api/v1/{name}?force=true`
- `GET  /api/v1/resources` (list attachments)
- `GET  /api/v1/{name}/binary` (download attachment)
- `POST /api/v1/resources` (upload attachment, JSON with base64 content)

## License

MIT

## Credits

- [usememos/memos](https://github.com/usememos/memos) — the upstream server
- [RyoJerryYu/obsidian-memos-sync](https://github.com/RyoJerryYu/obsidian-memos-sync) — design inspiration (different sync model though)