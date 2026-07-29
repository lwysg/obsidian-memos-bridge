import { ItemView, WorkspaceLeaf } from "obsidian";
import type MemosBridgePlugin from "../main";

export const VIEW_TYPE_MEMOS = "memos-bridge-view";

/**
 * 侧边栏视图：备忘录列表。
 * 点击可打开对应的 .md 文件。
 *
 * v1 保持简洁：显示同步状态。
 * v2 会加上瀑布流卡片 UI（Thino 风格）。
 */
export class MemosBridgeView extends ItemView {
	private plugin: MemosBridgePlugin;

	constructor(leaf: WorkspaceLeaf, plugin: MemosBridgePlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_MEMOS;
	}

	getDisplayText(): string {
		return "Memos";
	}

	getIcon(): string {
		return "message-square";
	}

	async onOpen(): Promise<void> {
		const container = this.containerEl.children[1] as HTMLElement;
		container.empty();
		container.createEl("h4", { text: "Memos" });
		container.createEl("p", {
			text: "最近备忘录将在此显示。使用命令面板 → “Memos Bridge: 立即同步” 来刷新。",
			attr: { style: "color: var(--text-muted); font-size: var(--font-small)" },
		});
		const status = container.createEl("div", { attr: { class: "memos-bridge-status" } });
		status.createEl("p", {
			text: `服务器：${this.plugin.settings.memosAPIURL}`,
			attr: { style: "font-family: var(--font-monospace); font-size: var(--font-smallest)" },
		});
	}
}