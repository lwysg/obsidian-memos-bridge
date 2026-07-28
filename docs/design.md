# memos-bridge — design notes

## Goal

Obsidian ↔ usememos bidirectional sync:
- Memos new → generate `.md` in vault (preserves Obsidian note ecosystem)
- vault `.md` modifications → pushed to memos
- Memos archive/delete → vault `.md` state marked `_archived: true` (no physical delete by default)
- Attachment / image flow both directions
- Conflict: if remote `updateTime` newer than our `synced_at`, remote wins + backup local to `.conflict-<ts>.bak`

## File layout

```
<vault>/Memos/
  2026/
    07/
      2026-07-28T13-42-15Z__abc123def.md
  .attachments/
    memos_abc123def_pic.png
```

File name: `{ISO timestamp}-{memo short ID}.md`
- ISO timestamp uses `:` -> `-` for filename safety
- Short ID = memo name tail (memos/abc123 -> abc123)
- `__` delimiter between ISO and short ID avoids ambiguity with the `-` inside ISO timestamps

## Frontmatter schema

```yaml
---
memos: memos/abc123def          # canonical remote identifier
created: 2026-07-28T13:42:15Z
updated: 2026-07-28T13:42:15Z
visibility: PRIVATE
state: NORMAL
pinned: false
tags:
  - work
  - urgent
synced_at: 2026-07-28T14:00:00Z  # when we last successfully synced
local_change: false               # true => next sync will push
---
```

## Sync state machine

```
   startup
     │
     ▼
   load remote (paginated listMemos)
     │
     ▼
   scan vault (cachedRead each .md in syncFolder)
     │
     ▼
   diff & merge (union by name)
     │
     ├── only remote → pull (write .md)
     ├── only local + local_change → push_create (POST /memos, rename file)
     ├── only local without local_change → leave (user might be typing)
     ├── both + local_change true → push_update (PATCH /memos/{name})
     │     └── conflict: remote.updated > synced_at → remote wins, backup local, pull remote
     ├── both + remote content differs → pull (remote wins)
     └── both unchanged → skip
```

## API client (REST)

Pure REST/JSON, uses Obsidian `requestUrl` (Electron, no CORS). Verified against memos 0.22–0.29.x.

```typescript
class MemosClient {
  constructor(baseUrl: string, token: string);

  signin(username, password): {token, user}
  me(): User
  ping(): PingResponse

  listMemos({pageSize, pageToken, filter, orderBy}): {memos, nextPageToken}
  getMemo(name): Memo
  createMemo({content, visibility, state, pinned}): Memo
  patchMemo(name, {content, visibility, state, pinned}): Memo
  deleteMemo(name, force?): void
  archiveMemo(name, archived): Memo

  listResources({pageSize, pageToken}): {resources, nextPageToken}
  getResourceBinary(name): ArrayBuffer
  createResource({filename, content, type}): Resource
}
```

Important wire-format notes (verified against 0.29.1):
- POST/PATCH memos use **flat body**, NOT nested under `memo: {...}`
- Don't escape `\n` — pass real newlines

## Module layout

```
src/
├── main.ts                       # Plugin entry, lifecycle, commands
├── settings.ts                   # Settings types + defaults
├── api/
│   ├── client.ts                 # MemosClient (REST wrapper)
│   ├── types.ts                  # Memo/Resource/User TS types
│   └── errors.ts                 # MemosApiError + retry
├── sync/
│   ├── engine.ts                 # State machine + orchestration
│   ├── mapper.ts                 # Memo ↔ .md conversion
│   └── store.ts                  # (future) persistent state
├── vault/
│   ├── layout.ts                 # Path conventions (pure strings, no Obsidian API)
│   └── watcher.ts                # vault.on('modify') → local_change: true
├── ui/
│   ├── settings-tab.ts
│   ├── memo-view.ts              # ItemView side panel
│   └── quick-capture.ts          # (inline in main.ts for now)
└── util/
    ├── frontmatter.ts            # YAML parse/serialize (minimal, no js-yaml dep)
    └── log.ts                    # console wrapper
```

## Commands (palette)

- `Memos Bridge: Sync now` — bidirectional
- `Memos Bridge: Force pull all from remote`
- `Memos Bridge: Force push all local changes`
- `Memos Bridge: Quick capture` — prompt, create memo
- `Memos Bridge: Open Memos view` — side panel
- `Memos Bridge: Archive current memo`

## Known limitations / TODO

1. **Large memo libraries**: listMemos must paginate (pageSize ≤ 1000)
2. **Large attachments**: > 50MB images shouldn't go through base64; warn user
3. **Sync trigger**: `vault.on('modify')` would fire on our own writes — we use a `_suppress` WeakSet to skip those
4. **Offline**: edits queue in memory, flush on reconnect (not yet implemented)
5. **Conflict UI**: v1 = "remote wins + backup local to .conflict.md"; v2 = visual merge
6. **Multi-version API**: assume modern (0.22+); older versions need adapter