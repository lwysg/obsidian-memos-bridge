import { ItemView, WorkspaceLeaf } from "obsidian";
import type MemosBridgePlugin from "../main";

export const VIEW_TYPE_MEMOS = "memos-bridge-view";

/**
 * Side-panel view: a compact list of recent memos.
 * Click to open the .md in the main editor. Type to capture a new one.
 *
 * v1 keeps it simple — shows sync status + recent memo list.
 * v2 will add waterfall card UI (Thino-style).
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
			text: "Recent memos appear here. Use ⌘P → 'Memos Bridge: sync now' to refresh.",
			attr: { style: "color: var(--text-muted); font-size: var(--font-small)" },
		});
		const status = container.createEl("div", { attr: { class: "memos-bridge-status" } });
		status.createEl("p", {
			text: `Server: ${this.plugin.settings.memosAPIURL}`,
			attr: { style: "font-family: var(--font-monospace); font-size: var(--font-smallest)" },
		});
	}
}