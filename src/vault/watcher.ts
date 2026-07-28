import { App, TFile } from "obsidian";
import { parseFrontmatter, serializeFrontmatter } from "../util/frontmatter";
import { log } from "../util/log";

/**
 * VaultWatcher — listens for .md modifications inside the sync folder and
 * marks the file's `local_change` frontmatter key so the next sync pushes it.
 *
 * IMPORTANT: We suppress our own writes (via _suppress flag) so pulling new
 * memos from remote doesn't trigger a push back.
 */
export class VaultWatcher {
	private app: App;
	private syncFolder: string;
	private _suppress: WeakSet<TFile> = new WeakSet();
	// use a no-op fallback to keep the vault event registration simple across
	// Obsidian versions where 'modify' event typing varies
	private handler: (file: TFile) => void;

	constructor(app: App, syncFolder: string) {
		this.app = app;
		this.syncFolder = syncFolder;
		this.handler = (file: TFile) => this.onModify(file);
	}

	start(): void {
		// The Obsidian API exposes both 'modify' (TFile) and 'rename' (string oldPath, string newPath)
		// on vault events; 'modify' is what we want.
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		(this.app.vault as any).on("modify", this.handler);
	}

	stop(): void {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		(this.app.vault as any).off("modify", this.handler);
	}

	/** Mark a file as "system-written" so subsequent modifications don't toggle local_change. */
	suppress(file: TFile): void {
		this._suppress.add(file);
	}

	private async onModify(file: TFile): Promise<void> {
		if (this._suppress.has(file)) return;
		if (!file.path.startsWith(this.syncFolder)) return;
		if (file.extension !== "md") return;

		try {
			const content = await this.app.vault.cachedRead(file);
			const { fm } = parseFrontmatter(content);
			// Only treat files with the `memos:` key as ours
			if (!fm.memos) return;
			// Already flagged? No work needed
			if (fm.local_change === true) return;

			fm.local_change = true;
			const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
			await this.app.vault.modify(file, serializeFrontmatter(fm, body));
			log.debug(`marked local_change on ${file.path}`);
		} catch (e) {
			log.warn(`watcher failed for ${file.path}: ${(e as Error).message}`);
		}
	}
}