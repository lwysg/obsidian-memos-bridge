import { App, Plugin, Notice, TFile } from "obsidian";
import { MemosClient } from "./api/client";
import { SyncEngine } from "./sync/engine";
import { VaultWatcher } from "./vault/watcher";
import { MemosBridgeSettings, DEFAULT_SETTINGS } from "./settings";
import { MemosBridgeSettingTab } from "./ui/settings-tab";
import { log } from "./util/log";
import { ensureFile, buildFileContent, parseLocalFile } from "./sync/mapper";

const VIEW_TYPE_MEMOS = "memos-bridge-view";

export default class MemosBridgePlugin extends Plugin {
	settings!: MemosBridgeSettings;
	client!: MemosClient;
	watcher!: VaultWatcher;
	private intervalId: number | null = null;
	private syncRunning = false;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.client = new MemosClient(this.settings.memosAPIURL, this.settings.memosAPIToken);
		this.watcher = new VaultWatcher(this.app, this.settings.syncFolder);
		this.watcher.start();

		this.addCommand({
			id: "sync-now",
			name: "立即同步",
			callback: () => void this.sync({ force: false, source: "manual" }),
		});
		this.addCommand({
			id: "force-pull",
			name: "强制拉取全部远程备忘录",
			callback: () => void this.sync({ force: true, direction: "pull", source: "manual" }),
		});
		this.addCommand({
			id: "force-push",
			name: "强制推送全部本地修改",
			callback: () => void this.sync({ force: true, direction: "push", source: "manual" }),
		});
		this.addCommand({
			id: "quick-capture",
			name: "快速录入",
			callback: () => void this.quickCapture(),
		});
		this.addCommand({
			id: "open-view",
			name: "打开备忘录侧边栏",
			callback: () => void this.activateMemosView(),
		});
		this.addCommand({
			id: "archive-current",
			name: "归档当前备忘录",
			checkCallback: (checking) => {
				const f = this.app.workspace.getActiveFile();
				const isMemos = !!f && f.path.startsWith(this.settings.syncFolder);
				if (checking) return isMemos;
				if (isMemos && f) void this.archiveLocal(f as TFile);
				return true;
			},
		});

		this.addRibbonIcon("refresh-cw", "Memos Bridge: 立即同步", () =>
			void this.sync({ force: false, source: "ribbon" }),
		);

		this.addSettingTab(new MemosBridgeSettingTab(this.app, this));

		const { MemosBridgeView } = await import("./ui/memo-view");
		this.registerView(VIEW_TYPE_MEMOS, (leaf) => new MemosBridgeView(leaf, this));

		this.restartInterval();

		if (this.settings.syncOnStartup) {
			setTimeout(() => void this.sync({ force: false, source: "startup" }), 1500);
		}

		log.info("memos-bridge 已加载");
	}

	onunload(): void {
		this.watcher?.stop();
		if (this.intervalId !== null) {
			window.clearInterval(this.intervalId);
			this.intervalId = null;
		}
	}

	async loadSettings(): Promise<void> {
		const data = await this.loadData();
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data || {});
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.client = new MemosClient(this.settings.memosAPIURL, this.settings.memosAPIToken);
		this.watcher.stop();
		this.watcher = new VaultWatcher(this.app, this.settings.syncFolder);
		this.watcher.start();
	}

	restartInterval(): void {
		if (this.intervalId !== null) {
			window.clearInterval(this.intervalId);
			this.intervalId = null;
		}
		const sec = this.settings.syncIntervalSeconds;
		if (sec > 0) {
			this.intervalId = window.setInterval(
				() => void this.sync({ force: false, source: "interval" }),
				sec * 1000,
			);
			this.registerInterval(this.intervalId as unknown as number);
		}
	}

	async sync(opts: {
		force?: boolean;
		direction?: "pull" | "push";
		source?: string;
	} = {}): Promise<void> {
		if (this.syncRunning) {
			log.debug("同步已在运行中，跳过");
			return;
		}
		if (!this.settings.memosAPIToken) {
			new Notice("Memos Bridge：请先在设置中填入访问令牌");
			return;
		}
		this.syncRunning = true;
		try {
			new Notice(`Memos Bridge：正在同步…`);
			const engine = new SyncEngine(this.app, this.client, this.settings.syncFolder);
			engine.setSuppress((file: TFile) => this.watcher.suppress(file));
			const { outcomes, stats } = await engine.sync();
			this.reportStats(stats);
			log.info(`同步完成: ${JSON.stringify(stats)}`);
		} catch (e) {
			new Notice(`Memos Bridge 同步失败: ${(e as Error).message}`, 8000);
			log.error("同步失败", e);
		} finally {
			this.syncRunning = false;
		}
	}

	private reportStats(stats: { pulled: number; pushed: number; archived: number; deleted: number; conflicts: number; errors: number }): void {
		const parts: string[] = [];
		if (stats.pulled) parts.push(`↓${stats.pulled} 条已拉取`);
		if (stats.pushed) parts.push(`↑${stats.pushed} 条已推送`);
		if (stats.archived) parts.push(`${stats.archived} 条已归档`);
		if (stats.deleted) parts.push(`${stats.deleted} 条已删除`);
		if (stats.conflicts) parts.push(`!${stats.conflicts} 处冲突`);
		if (stats.errors) parts.push(`✗${stats.errors} 个错误`);
		const msg = parts.length ? `Memos Bridge：${parts.join("，")}` : "Memos Bridge：无需同步";
		new Notice(msg, 4000);
	}

	private async quickCapture(): Promise<void> {
		const { MarkdownView } = await import("obsidian");
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const text = window.prompt("快速录入备忘录", "");
		if (!text) return;
		try {
			const created = await this.client.createMemo({
				content: text,
				visibility: this.settings.defaultVisibility,
			});
			const local = await ensureFile(
				this.app,
				this.settings.syncFolder,
				created.createTime || new Date().toISOString(),
				created.name,
				buildFileContent({
					name: created.name,
					created: created.createTime || new Date().toISOString(),
					updated: created.updateTime || new Date().toISOString(),
					visibility: created.visibility,
					state: created.state,
					pinned: !!created.pinned,
					tags: created.tags || [],
					body: text,
					file: null as any,
					syncedAt: new Date().toISOString(),
					localChange: false,
				}),
			);
			this.watcher.suppress(local);
			new Notice(`Memos Bridge：已创建 ${created.name}`, 3000);
			if (view) {
				await view.leaf.openFile(local);
			}
		} catch (e) {
			new Notice(`Memos Bridge：创建失败: ${(e as Error).message}`, 8000);
		}
	}

	private async activateMemosView(): Promise<void> {
		const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_MEMOS);
		if (leaves.length) {
			this.app.workspace.revealLeaf(leaves[0]);
			return;
		}
		const leaf = this.app.workspace.getRightLeaf(false);
		if (!leaf) {
			new Notice("Memos Bridge：无法创建侧边栏");
			return;
		}
		await leaf.setViewState({ type: VIEW_TYPE_MEMOS, active: true });
		this.app.workspace.revealLeaf(leaf);
	}

	private async archiveLocal(file: TFile): Promise<void> {
		try {
			const content = await this.app.vault.cachedRead(file);
			const local = parseLocalFile(file, content);
			if (!local) {
				new Notice("这不是 Memos Bridge 管理的文件");
				return;
			}
			await this.client.archiveMemo(local.name, true);
			new Notice(`Memos Bridge：已归档 ${local.name}`);
			await this.sync({ source: "archive" });
		} catch (e) {
			new Notice(`Memos Bridge：归档失败: ${(e as Error).message}`, 8000);
		}
	}
}