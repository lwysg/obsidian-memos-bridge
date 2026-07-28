import { App, TFile } from "obsidian";
import { Memo, MemoName, Visibility, MemoState, RemoteMemoState } from "../api/types";
import { parseFrontmatter, serializeFrontmatter, ParsedFrontmatter } from "../util/frontmatter";
import { memoNameFromBasename, buildFilePath } from "../vault/layout";
import { log } from "../util/log";

/**
 * Bidirectional converter between memos API objects and local .md files.
 *
 * Frontmatter schema:
 *   memos:        "memos/abc123"  (required, the canonical key)
 *   created:      ISO 8601
 *   updated:      ISO 8601
 *   visibility:   PRIVATE | PROTECTED | PUBLIC
 *   state:        NORMAL | ARCHIVED
 *   pinned:       true | false
 *   tags:         [string, ...]
 *   synced_at:    ISO 8601  (when we last successfully synced)
 *   local_change: true | false  (user has edited since last sync)
 */

export interface LocalMemo {
	name: MemoName;
	created: string;
	updated: string;
	visibility: Visibility;
	state: MemoState;
	pinned: boolean;
	tags: string[];
	body: string;
	file: TFile;
	syncedAt: string;
	localChange: boolean;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

/**
 * Parse a local .md file into a LocalMemo. Returns null if the file isn't a
 * memos-bridge managed file (no `memos:` frontmatter key).
 */
export function parseLocalFile(file: TFile, content: string): LocalMemo | null {
	const { fm, body } = parseFrontmatter(content);
	const name = (fm.memos as string) || memoNameFromBasename(file.basename);
	if (!name || typeof name !== "string" || !name.startsWith("memos/")) return null;

	const created = (fm.created as string) || "";
	const updated = (fm.updated as string) || created;
	const visibility = (normalizeVisibility(fm.visibility) || "PRIVATE") as Visibility;
	const state = (normalizeState(fm.state) || "NORMAL") as MemoState;
	const pinned = fm.pinned === true || fm.pinned === "true";
	const tags = Array.isArray(fm.tags)
		? (fm.tags as string[])
		: typeof fm.tags === "string" && fm.tags
			? [fm.tags]
			: [];
	const syncedAt = (fm.synced_at as string) || "";
	const localChange = fm.local_change === true || fm.local_change === "true";

	return {
		name,
		created: ISO_RE.test(created) ? created : new Date().toISOString(),
		updated: ISO_RE.test(updated) ? updated : new Date().toISOString(),
		visibility,
		state,
		pinned,
		tags,
		body: body.trim() === "" && !content.includes("\n---\n") ? content.trim() : body.replace(/^\n+/, ""),
		file,
		syncedAt,
		localChange,
	};
}

function normalizeVisibility(v: unknown): Visibility | null {
	if (v === "PRIVATE" || v === "PROTECTED" || v === "PUBLIC") return v;
	return null;
}

function normalizeState(s: unknown): MemoState | null {
	if (s === "NORMAL" || s === "ARCHIVED") return s;
	return null;
}

/**
 * Build the .md content (frontmatter + body) for a memo. If `localChange` is
 * true, sets `local_change: true` so the next sync will push to remote.
 */
export function buildFileContent(local: LocalMemo): string {
	const fm: ParsedFrontmatter = {
		memos: local.name,
		created: local.created,
		updated: local.updated,
		visibility: local.visibility,
		state: local.state,
		pinned: local.pinned,
	};
	if (local.tags.length > 0) fm.tags = local.tags;
	fm.synced_at = local.syncedAt;
	if (local.localChange) fm.local_change = true;
	return serializeFrontmatter(fm, local.body);
}

export function buildFileContentFromRemote(remote: RemoteMemoState): string {
	const fm: ParsedFrontmatter = {
		memos: remote.name,
		created: isoFromGoTime(remote.updated),
		updated: remote.updated,
		visibility: remote.visibility,
		state: remote.state,
		pinned: remote.pinned,
	};
	if (remote.tags.length > 0) fm.tags = remote.tags;
	fm.synced_at = new Date().toISOString();
	return serializeFrontmatter(fm, remote.content);
}

/** Convert API Memo to RemoteMemoState for diffing. */
export function remoteStateFromMemo(m: Memo): RemoteMemoState {
	return {
		name: m.name,
		updated: m.updateTime,
		content: m.content,
		visibility: m.visibility || "PRIVATE",
		state: m.state || "NORMAL",
		pinned: !!m.pinned,
		tags: m.tags || [],
		resources: m.resources || [],
	};
}

/** Convert a local memo to the API shape used for create/update. */
export function localToApiPatchInput(local: LocalMemo): {
	content: string;
	visibility: Visibility;
	state: MemoState;
	pinned: boolean;
} {
	return {
		content: local.body,
		visibility: local.visibility,
		state: local.state,
		pinned: local.pinned,
	};
}

/**
 * Find or create the .md file for a given memo name, using the supplied
 * sync folder. If a file with the expected path doesn't exist, creates it
 * with the supplied content. Returns the TFile.
 */
export async function ensureFile(
	app: App,
	syncFolder: string,
	createTimeIso: string,
	memoName: string,
	content: string,
): Promise<TFile> {
	const path = buildFilePath(syncFolder, createTimeIso, memoName);
	const dir = path.split("/").slice(0, -1).join("/");
	if (!(await app.vault.adapter.exists(dir))) {
		await app.vault.createFolder(dir);
	}
	const existing = app.vault.getAbstractFileByPath(path);
	if (existing instanceof TFile) {
		return existing;
	}
	return await app.vault.create(path, content);
}

/** Convert ISO/RFC 3339 to ISO (or fall back to now on bad input). */
export function isoFromGoTime(t: string): string {
	const d = new Date(t);
	if (isNaN(d.getTime())) return new Date().toISOString();
	return d.toISOString();
}

export function debugLocalSummary(l: LocalMemo): string {
	return `${l.name} updated=${l.updated} vis=${l.visibility} state=${l.state} local_change=${l.localChange} tags=${l.tags.join(",")}`;
}

log.debug("mapper module loaded");