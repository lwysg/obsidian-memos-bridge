import { App, PluginSettingTab, Setting } from "obsidian";
import type MemosBridgePlugin from "../main";
import { DEFAULT_SETTINGS } from "../settings";
import { log } from "../util/log";

// Obsidian's `Notice` is a globally registered class; reference via globalThis.
const ObsidianNotice = (globalThis as any).Notice;

export class MemosBridgeSettingTab extends PluginSettingTab {
	private plugin: MemosBridgePlugin;

	constructor(app: App, plugin: MemosBridgePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl("h2", { text: "Memos Bridge" });
		containerEl.createEl("p", {
			text: "Two-way sync between Obsidian and a usememos instance.",
			attr: { style: "color: var(--text-muted)" },
		});

		containerEl.createEl("h3", { text: "Server" });

		new Setting(containerEl)
			.setName("Memos API URL")
			.setDesc("e.g. https://memos.example.com (no trailing slash, no /api/v1)")
			.addText((t) => {
				t.setPlaceholder(DEFAULT_SETTINGS.memosAPIURL);
				t.setValue(this.plugin.settings.memosAPIURL);
				t.onChange(async (v) => {
					this.plugin.settings.memosAPIURL = v.trim();
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Access token")
			.setDesc("PAT from Settings → My Access Tokens (recommended) or short-lived token from signin.")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setPlaceholder("memos_pat_…");
				t.setValue(this.plugin.settings.memosAPIToken);
				t.onChange(async (v) => {
					this.plugin.settings.memosAPIToken = v.trim();
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Test connection")
			.setDesc("Verify URL + token by calling /api/v1/auth/me.")
			.addButton((b) => {
				b.setButtonText("Test");
				b.setWarning();
				b.onClick(async () => {
					try {
						const u = await this.plugin.client.me();
						new ObsidianNotice(`✓ Connected as ${u.username || u.name}`);
					} catch (e) {
						new ObsidianNotice(`✗ ${(e as Error).message}`, 8000);
					}
				});
			});

		containerEl.createEl("h3", { text: "Folders & sync" });

		new Setting(containerEl)
			.setName("Sync folder")
			.setDesc("Vault folder where memos .md files live.")
			.addText((t) => {
				t.setValue(this.plugin.settings.syncFolder);
				t.onChange(async (v) => {
					this.plugin.settings.syncFolder = v.trim();
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Attachment folder")
			.setDesc("Vault folder for downloaded memo attachments.")
			.addText((t) => {
				t.setValue(this.plugin.settings.attachmentFolder);
				t.onChange(async (v) => {
					this.plugin.settings.attachmentFolder = v.trim();
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Sync interval (seconds)")
			.setDesc("Background sync cadence. 0 disables.")
			.addText((t) => {
				t.inputEl.type = "number";
				t.setValue(String(this.plugin.settings.syncIntervalSeconds));
				t.onChange(async (v) => {
					const n = Number(v);
					if (Number.isFinite(n) && n >= 0) {
						this.plugin.settings.syncIntervalSeconds = n;
						await this.plugin.saveSettings();
						this.plugin.restartInterval();
					}
				});
			});

		new Setting(containerEl)
			.setName("Sync on startup")
			.addToggle((t) => {
				t.setValue(this.plugin.settings.syncOnStartup);
				t.onChange(async (v) => {
					this.plugin.settings.syncOnStartup = v;
					await this.plugin.saveSettings();
				});
			});

		containerEl.createEl("h3", { text: "Defaults" });

		new Setting(containerEl)
			.setName("Default visibility")
			.addDropdown((d) => {
				d.addOptions({ PRIVATE: "PRIVATE", PROTECTED: "PROTECTED", PUBLIC: "PUBLIC" });
				d.setValue(this.plugin.settings.defaultVisibility);
				d.onChange(async (v) => {
					this.plugin.settings.defaultVisibility = v as any;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Conflict strategy")
			.setDesc("When both local and remote changed since last sync.")
			.addDropdown((d) => {
				d.addOptions({
					remote_wins: "Remote wins (default, safe)",
					local_wins: "Local wins (force push)",
					manual: "Manual (leave both files, log conflict)",
				});
				d.setValue(this.plugin.settings.conflictStrategy);
				d.onChange(async (v) => {
					this.plugin.settings.conflictStrategy = v as any;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Delete local when remote deletes")
			.setDesc("DANGEROUS: physical delete of local .md if remote deletes the memo.")
			.addToggle((t) => {
				t.setValue(this.plugin.settings.deleteLocalOnRemoteDelete);
				t.onChange(async (v) => {
					this.plugin.settings.deleteLocalOnRemoteDelete = v;
					await this.plugin.saveSettings();
				});
			});
	}
}

log.debug("settings-tab module loaded");