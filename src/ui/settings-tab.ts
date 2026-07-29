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
			text: "Obsidian 与 Memos 之间的双向同步插件。",
			attr: { style: "color: var(--text-muted)" },
		});

		containerEl.createEl("h3", { text: "服务器" });

		new Setting(containerEl)
			.setName("Memos API 地址")
			.setDesc("例如 https://memos.example.com（不加尾部斜杠，不要加 /api/v1）")
			.addText((t) => {
				t.setPlaceholder(DEFAULT_SETTINGS.memosAPIURL);
				t.setValue(this.plugin.settings.memosAPIURL);
				t.onChange(async (v) => {
					this.plugin.settings.memosAPIURL = v.trim();
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("访问令牌")
			.setDesc("在 Memos 网页设置 → 我的访问令牌 中生成（推荐 PAT），或使用登入获取的短期令牌。")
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
			.setName("测试连接")
			.setDesc("通过调用 /api/v1/auth/me 验证地址和令牌是否正确。")
			.addButton((b) => {
				b.setButtonText("测试");
				b.setWarning();
				b.onClick(async () => {
					try {
						const u = await this.plugin.client.me();
						new ObsidianNotice(`✓ 已连接，用户：${u.username || u.name}`);
					} catch (e) {
						new ObsidianNotice(`✗ ${(e as Error).message}`, 8000);
					}
				});
			});

		containerEl.createEl("h3", { text: "同步设置" });

		new Setting(containerEl)
			.setName("同步文件夹")
			.setDesc("备忘录 .md 文件存放的 Vault 文件夹。")
			.addText((t) => {
				t.setValue(this.plugin.settings.syncFolder);
				t.onChange(async (v) => {
					this.plugin.settings.syncFolder = v.trim();
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("附件文件夹")
			.setDesc("从 Memos 下载的附件存放的 Vault 文件夹。")
			.addText((t) => {
				t.setValue(this.plugin.settings.attachmentFolder);
				t.onChange(async (v) => {
					this.plugin.settings.attachmentFolder = v.trim();
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("同步间隔（秒）")
			.setDesc("后台自动同步的时间间隔。设为 0 则禁用。")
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
			.setName("启动时自动同步")
			.addToggle((t) => {
				t.setValue(this.plugin.settings.syncOnStartup);
				t.onChange(async (v) => {
					this.plugin.settings.syncOnStartup = v;
					await this.plugin.saveSettings();
				});
			});

		containerEl.createEl("h3", { text: "默认值" });

		new Setting(containerEl)
			.setName("默认可见性")
			.addDropdown((d) => {
				d.addOptions({ PRIVATE: "私有", PROTECTED: "受保护", PUBLIC: "公开" });
				d.setValue(this.plugin.settings.defaultVisibility);
				d.onChange(async (v) => {
					this.plugin.settings.defaultVisibility = v as any;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("冲突处理策略")
			.setDesc("本地和远程都发生过修改时的处理方式。")
			.addDropdown((d) => {
				d.addOptions({
					remote_wins: "远程优先（默认，安全）",
					local_wins: "本地优先（强制推送）",
					manual: "手动处理（保留两侧文件，记录冲突）",
				});
				d.setValue(this.plugin.settings.conflictStrategy);
				d.onChange(async (v) => {
					this.plugin.settings.conflictStrategy = v as any;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("远程删除时同步删除本地文件")
			.setDesc("危险：远程删除备忘录时，会物理删除本地 .md 文件。")
			.addToggle((t) => {
				t.setValue(this.plugin.settings.deleteLocalOnRemoteDelete);
				t.onChange(async (v) => {
					this.plugin.settings.deleteLocalOnRemoteDelete = v;
					await this.plugin.saveSettings();
				});
			});
	}
}

log.debug("settings-tab 模块已加载");