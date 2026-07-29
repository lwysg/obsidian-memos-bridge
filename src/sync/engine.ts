import { App, TFile } from "obsidian";
import { MemosClient } from "../api/client";
import {
	LocalMemo,
	parseLocalFile,
	buildFileContent,
	buildFileContentFromRemote,
	remoteStateFromMemo,
	ensureFile,
	localToApiPatchInput,
} from "./mapper";
import { buildFilePath } from "../vault/layout";
import { RemoteMemoState } from "../api/types";
import { log } from "../util/log";

export type SyncOutcome =
	| { kind: "pull"; name: string; file: TFile }
	| { kind: "push_create"; name: string; file: TFile }
	| { kind: "push_update"; name: string; file: TFile }
	| { kind: "archive"; name: string; file: TFile }
	| { kind: "skip_unchanged"; name: string }
	| { kind: "conflict_remote_wins"; name: string; file: TFile; backupPath: string }
	| { kind: "delete_local"; name: string; file: TFile }
	| { kind: "error"; name?: string; error: string };

export interface SyncStats {
	pulled: number;
	pushed: number;
	archived: number;
	deleted: number;
	conflicts: number;
	errors: number;
}

/**
 * SyncEngine — orchestrates a single bidirectional sync pass.
 *
 * 1. Load all remote memos (paginated, since `filter` ordering is buggy in 0.29).
 * 2. Scan all .md files under syncFolder for LocalMemo entries.
 * 3. For each memo name in the union:
 *    - only remote → pull (write .md)
 *    - only local with local_change → push_create (POST /memos)
 *    - only local without local_change → leave (user might be in the middle of typing)
 *    - both, local_change true → push_update (PATCH /memos/{name}); if remote
 *      updated since localChange was set, treat as conflict (remote wins, backup local)
 *    - both, local_change false → if remote content != local content, pull (remote wins)
 * 4. Remote-only ARCHIVED memos still get pulled (so user can see them).
 *
 * IMPORTANT: Every time this engine writes a local file (pull, push, archive,
 * conflict resolution), it calls `suppress(file)` FIRST so that the VaultWatcher
 * does NOT re-flag `local_change: true` on the file it just wrote. Without this,
 * the next sync would see `local_change === true` and push the same content again
 * forever.
 */
export class SyncEngine {
	private app: App;
	private client: MemosClient;
	private syncFolder: string;
	// Hook to mark a file as "system-written" so the VaultWatcher skips it.
	private suppress: ((file: TFile) => void) | undefined;

	constructor(app: App, client: MemosClient, syncFolder: string) {
		this.app = app;
		this.client = client;
		this.syncFolder = syncFolder;
	}

	/** Wire the VaultWatcher's suppress so engine writes don't re-flag files. */
	setSuppress(suppress: (file: TFile) => void) {
		this.suppress = suppress;
	}

	async sync(): Promise<{ outcomes: SyncOutcome[]; stats: SyncStats }> {
		const outcomes: SyncOutcome[] = [];
		const stats: SyncStats = {
			pulled: 0,
			pushed: 0,
			archived: 0,
			deleted: 0,
			conflicts: 0,
			errors: 0,
		};

		// ---- 1. Load remote ----
		let remoteByName = new Map<string, RemoteMemoState>();
		try {
			remoteByName = await this.loadAllRemote();
			log.info(`loaded ${remoteByName.size} remote memos`);
		} catch (e) {
			outcomes.push({ kind: "error", error: `failed to list remote memos: ${(e as Error).message}` });
			stats.errors++;
			return { outcomes, stats };
		}

		// ---- 2. Scan local ----
		const localByName = new Map<string, LocalMemo>();
		for (const file of this.iterMemosFiles()) {
			try {
				const content = await this.app.vault.cachedRead(file);
				const local = parseLocalFile(file, content);
				if (local) localByName.set(local.name, local);
			} catch (e) {
				log.warn(`failed to read local ${file.path}: ${(e as Error).message}`);
			}
		}
		log.info(`scanned ${localByName.size} local memos`);

		// ---- 3. Union & process ----
		const allNames = new Set<string>([...remoteByName.keys(), ...localByName.keys()]);
		for (const name of allNames) {
			const remote = remoteByName.get(name);
			const local = localByName.get(name);
			try {
				const out = await this.processOne(name, remote, local);
				outcomes.push(out);
				switch (out.kind) {
					case "pull":
						stats.pulled++;
						break;
					case "push_create":
					case "push_update":
						stats.pushed++;
						break;
					case "archive":
						stats.archived++;
						break;
					case "delete_local":
						stats.deleted++;
						break;
					case "conflict_remote_wins":
						stats.conflicts++;
						break;
					case "error":
						stats.errors++;
						break;
				}
			} catch (e) {
				outcomes.push({ kind: "error", name, error: (e as Error).message });
				stats.errors++;
				log.error(`sync error for ${name}:`, e);
			}
		}

		return { outcomes, stats };
	}

	private async processOne(
		name: string,
		remote: RemoteMemoState | undefined,
		local: LocalMemo | undefined,
	): Promise<SyncOutcome> {
		// only-remote → pull
		if (remote && !local) {
			return await this.pullOne(remote);
		}
		// only-local
		if (local && !remote) {
			if (local.localChange) {
				return await this.pushCreate(local);
			}
			// Orphan local file with no remote counterpart and no local change.
			// Default: leave it (user might be in the middle of typing).
			return { kind: "skip_unchanged", name };
		}
		// both
		if (remote && local) {
			return await this.reconcileBoth(remote, local);
		}
		return { kind: "skip_unchanged", name };
	}

	private async reconcileBoth(remote: RemoteMemoState, local: LocalMemo): Promise<SyncOutcome> {
		// ARCHIVED on remote → mark local ARCHIVED
		if (remote.state === "ARCHIVED" && local.state !== "ARCHIVED") {
			local.state = "ARCHIVED";
			local.localChange = false;
			local.syncedAt = new Date().toISOString();
			this.suppress?.(local.file);
			await this.app.vault.modify(local.file, buildFileContent(local));
			return { kind: "archive", name: local.name, file: local.file };
		}

		// Local has unsynced changes → push
		if (local.localChange) {
			// Conflict detection: was remote updated after our last sync?
			if (local.syncedAt && new Date(remote.updated).getTime() > new Date(local.syncedAt).getTime()) {
				// Remote wins. Backup local file and pull remote.
				const backupName = `${local.file.basename}.conflict-${Date.now()}.bak`;
				const dir = local.file.path.split("/").slice(0, -1).join("/");
				const backupPath = dir ? `${dir}/${backupName}` : backupName;
				await this.app.vault.rename(local.file, backupPath);
				const newLocal: LocalMemo = {
					...local,
					localChange: false,
					syncedAt: new Date().toISOString(),
					body: remote.content,
					updated: remote.updated,
					visibility: remote.visibility,
					state: remote.state,
					pinned: remote.pinned,
					tags: remote.tags,
				};
				const newFile = await ensureFile(
					this.app,
					this.syncFolder,
					newLocal.created,
					newLocal.name,
					buildFileContent(newLocal),
				);
				this.suppress?.(newFile);
				return { kind: "conflict_remote_wins", name: local.name, file: newFile, backupPath };
			}
			// No conflict — push
			return await this.pushUpdate(local);
		}

		// No local change. Compare content/state/visibility.
		if (
			remote.content !== local.body ||
			remote.visibility !== local.visibility ||
			remote.state !== local.state ||
			remote.pinned !== local.pinned ||
			!arrayEq(remote.tags, local.tags)
		) {
			// Remote is newer → pull
			return await this.pullOne(remote);
		}
		return { kind: "skip_unchanged", name: local.name };
	}

	private async pullOne(remote: RemoteMemoState): Promise<SyncOutcome> {
		const file = await ensureFile(
			this.app,
			this.syncFolder,
			isoFromGoTime(remote.updated),
			remote.name,
			buildFileContentFromRemote(remote),
		);
		this.suppress?.(file);
		return { kind: "pull", name: remote.name, file };
	}

	private async pushCreate(local: LocalMemo): Promise<SyncOutcome> {
		const created = await this.client.createMemo(localToApiPatchInput(local));
		const newLocal: LocalMemo = {
			...local,
			name: created.name,
			created: created.createTime || local.created,
			updated: created.updateTime || local.updated,
			visibility: (created.visibility || local.visibility) as any,
			state: (created.state || local.state) as any,
			pinned: !!created.pinned,
			tags: created.tags || local.tags,
			localChange: false,
			syncedAt: new Date().toISOString(),
		};
		const expectedPath = buildFilePath(this.syncFolder, newLocal.created, newLocal.name);
		const content = buildFileContent(newLocal);

		// Move existing local file to the new path (server-assigned short ID may differ)
		if (local.file.path !== expectedPath) {
			const dir = local.file.path.split("/").slice(0, -1).join("/");
			const base = expectedPath.split("/").pop()!;
			const newPath = dir ? `${dir}/${base}` : base;
			await this.app.vault.rename(local.file, newPath);
		}
		// Overwrite content with the canonical content (including server-set timestamps)
		const newFile = this.app.vault.getAbstractFileByPath(expectedPath);
		if (newFile instanceof TFile) {
			this.suppress?.(newFile);
			await this.app.vault.modify(newFile, content);
			return { kind: "push_create", name: newLocal.name, file: newFile };
		}
		// Fallback: file vanished mid-flight; create it
		const newCreated = await this.app.vault.create(expectedPath, content);
		this.suppress?.(newCreated);
		return { kind: "push_create", name: newLocal.name, file: newCreated };
	}

	private async pushUpdate(local: LocalMemo): Promise<SyncOutcome> {
		const updated = await this.client.patchMemo(local.name, localToApiPatchInput(local));
		const newLocal: LocalMemo = {
			...local,
			updated: updated.updateTime || local.updated,
			visibility: (updated.visibility || local.visibility) as any,
			state: (updated.state || local.state) as any,
			pinned: !!updated.pinned,
			tags: updated.tags || local.tags,
			localChange: false,
			syncedAt: new Date().toISOString(),
		};
		this.suppress?.(local.file);
		await this.app.vault.modify(local.file, buildFileContent(newLocal));
		return { kind: "push_update", name: newLocal.name, file: local.file };
	}

	private async loadAllRemote(): Promise<Map<string, RemoteMemoState>> {
		const map = new Map<string, RemoteMemoState>();
		let token: string | undefined;
		do {
			const page = await this.client.listMemos({ pageSize: 200, pageToken: token });
			for (const m of page.memos) {
				map.set(m.name, remoteStateFromMemo(m));
			}
			token = page.nextPageToken;
		} while (token);
		return map;
	}

	private *iterMemosFiles(): Generator<TFile> {
		const folder = this.app.vault.getFolderByPath(this.syncFolder);
		if (!folder) return;
		const stack: any[] = [folder];
		while (stack.length) {
			const f = stack.pop();
			if (!f) continue;
			if ("children" in f) {
				stack.push(...f.children);
			} else if (f instanceof TFile && f.extension === "md") {
				yield f;
			}
		}
	}
}

function arrayEq(a: string[], b: string[]): boolean {
	if (a.length !== b.length) return false;
	const sa = [...a].sort();
	const sb = [...b].sort();
	return sa.every((v, i) => v === sb[i]);
}

function isoFromGoTime(t: string): string {
	const d = new Date(t);
	return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}