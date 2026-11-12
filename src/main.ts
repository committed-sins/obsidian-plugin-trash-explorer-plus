import { App, FileSystemAdapter, Notice, Platform, Plugin, PluginSettingTab, Setting } from "obsidian";
import { desktopPathGuard, guardedAdapter } from "./adapter";
import { Trash } from "./models";
import { ConfirmModal, TrashExplorerView, VIEW_TYPE } from "./view";
import { LOCAL_KEY, Retention, readLocal, sourcePath, type Adapter, type Destination } from "./retention";

interface Preferences {
	enabled: boolean;
	retentionDays: number;
	intervalMinutes: number;
	onStartup: boolean;
	onQuit: boolean;
	destination: Destination;
}
const defaults: Preferences = { enabled: false, retentionDays: 60, intervalMinutes: 60,
	onStartup: true, onQuit: false, destination: "system" };

export default class TrashExplorerPlus extends Plugin {
	settings: Preferences = { ...defaults };
	retention!: Retention;
	private trash!: Trash;
	private interval?: number;
	private checking = false;
	private refreshTimer?: number;
	private loaded = false;

	async onload() {
		// The original plugin and Plus must not both manage .trash.
		if (this.app.workspace.getLeavesOfType("trash-explorer").length)
			new Notice("Disable the original Trash Explorer before using Trash Explorer Plus.", 10000);
		const raw: unknown = await this.loadData();
		if (raw && typeof raw === "object") {
			const data = raw as Record<string, unknown>;
			this.settings.enabled = data.enabled === true;
			this.settings.onStartup = data.onStartup !== false;
			this.settings.onQuit = data.onQuit === true;
			if (Number.isInteger(data.retentionDays) && Number(data.retentionDays) >= 1 && Number(data.retentionDays) <= 36500)
				this.settings.retentionDays = Number(data.retentionDays);
			if (Number.isInteger(data.intervalMinutes) && Number(data.intervalMinutes) >= 1 && Number(data.intervalMinutes) <= 10080)
				this.settings.intervalMinutes = Number(data.intervalMinutes);
			if (data.destination === "permanent") this.settings.destination = "permanent";
		}
		const uuid = () => crypto.randomUUID();
		const local = readLocal(this.app.loadLocalStorage(LOCAL_KEY), uuid, this.defaultDeviceName());
		const rawAdapter = this.app.vault.adapter;
		let guarded: Adapter = rawAdapter;
		if (Platform.isDesktopApp && rawAdapter instanceof FileSystemAdapter) {
			guarded = guardedAdapter(rawAdapter, await desktopPathGuard(rawAdapter.getBasePath()));
		}
		this.retention = new Retention(guarded, local,
			state => this.app.saveLocalStorage(LOCAL_KEY, state), uuid);
		this.retention.save();
		this.trash = new Trash(this.retention);
		this.loaded = true;
		this.registerView(VIEW_TYPE, leaf => new TrashExplorerView(leaf, this.trash));
		this.addRibbonIcon("trash", "Open Trash Explorer Plus", () => { void this.open().catch(this.report); });
		this.addCommand({ id: "show-trash-explorer", name: "Show trash explorer", callback: () => { void this.open().catch(this.report); } });
		this.addCommand({ id: "clean-expired-trash", name: "Clean expired trash now", callback: () => {
			new ConfirmModal(this.app, "Clean expired trash", this.cleanupDescription(), "Clean expired items", async () => {
				await this.check(true);
			}).open();
		} });
		this.addCommand({ id: "adopt-existing-trash", name: "Adopt existing trash for retention", callback: () => this.adopt() });
		this.addCommand({ id: "empty-trash", name: "Empty trash", callback: () => {
			new ConfirmModal(this.app, "Empty trash",
				"Permanently delete ALL current .trash contents, including unmanaged items, incomplete sync entries and folders? This ignores retention and cannot be undone.",
				"Empty trash", async () => {
					await this.retention.empty(); await this.refresh(); new Notice("Emptied the trash");
				}).open();
		} });
		this.addCommand({ id: "refresh-trash", name: "Refresh trash index", callback: () => { void this.refresh().catch(this.report); } });
		this.addSettingTab(new PlusSettings(this.app, this));
		// Intercept only the adapter's local-trash operation. System/permanent deletion
		// preferences and synchronizers using Vault.delete() retain their native semantics.
		const adapter = this.app.vault.adapter;
		// Keep the original function identity so unloading restores the exact method.
		// eslint-disable-next-line @typescript-eslint/unbound-method
		const original = adapter.trashLocal;
		const wrapped = async (path: string) => {
			if (!sourcePath(path)) return original.call(adapter, path);
			await this.retention.capture(path);
			this.scheduleRefresh();
		};
		adapter.trashLocal = wrapped;
		this.register(() => { if (adapter.trashLocal === wrapped) adapter.trashLocal = original; });
		this.registerEvent(this.app.vault.on("delete", () => this.scheduleRefresh()));
		this.registerEvent(this.app.workspace.on("quit", tasks => {
			if (this.settings.enabled && this.settings.onQuit) tasks.add(() => this.check(false));
		}));
		this.registerEvent(this.app.workspace.on("window-open", () => this.scheduleRefresh()));
		this.app.workspace.onLayoutReady(() => {
			if (!this.loaded) return;
			void this.refresh().then(() => {
				if (this.settings.enabled && this.settings.onStartup) return this.check(false);
			}).catch(this.report);
		});
		this.restartInterval();
	}
	private defaultDeviceName(): string {
		// Hostname is a display hint, never the identity. Mobile stays Node-free.
		if (Platform.isDesktopApp && typeof process !== "undefined" && process.env.COMPUTERNAME)
			return process.env.COMPUTERNAME.slice(0, 100);
		return `${Platform.isMobileApp ? "Mobile" : "Desktop"}-${crypto.randomUUID().slice(0, 8)}`;
	}
	onunload() {
		this.loaded = false;
		if (this.interval !== undefined) window.clearInterval(this.interval);
		if (this.refreshTimer !== undefined) window.clearTimeout(this.refreshTimer);
		this.retention?.stop();
		this.app.workspace.detachLeavesOfType(VIEW_TYPE);
	}
	readonly report = (error: unknown) => {
		console.error("Trash Explorer Plus:", error);
		new Notice(`Trash Explorer Plus: ${String(error)}`, 10000);
	};
	private scheduleRefresh() {
		if (!this.loaded) return;
		if (this.refreshTimer !== undefined) window.clearTimeout(this.refreshTimer);
		this.refreshTimer = window.setTimeout(() => { void this.refresh().catch(this.report); }, 750);
	}
	restartInterval() {
		if (this.interval !== undefined) window.clearInterval(this.interval);
		// Scan also when cleanup is disabled: observation starts when items arrive here.
		this.interval = window.setInterval(() => {
			if (this.checking) return;
			void (this.settings.enabled ? this.check(false) : this.refresh()).catch(this.report);
		}, this.settings.intervalMinutes * 60000);
	}
	async savePreferences() { await this.saveData(this.settings); this.restartInterval(); }
	cleanupDescription(): string {
		return `Only managed items first seen on this device at least ${this.settings.retentionDays} days ago are eligible. ` +
			(this.settings.destination === "system" ? "Move files to the system trash; keep them if unavailable." : "Permanently delete expired files. This cannot be undone.");
	}
	async check(manual: boolean) {
		if (this.checking) return;
		this.checking = true;
		try {
			const result = await this.retention.cleanup(this.settings.retentionDays, this.settings.destination);
			await this.refresh();
			if (manual || result.removed || result.skipped || result.errors.length)
				new Notice(`Trash Explorer Plus: ${result.removed} files cleaned, ${result.skipped} skipped, ${result.errors.length} errors.`, 8000);
			if (result.errors.length) console.warn("Trash Explorer Plus cleanup:", result.errors);
		} catch (error) { this.report(error); }
		finally { this.checking = false; }
	}
	adopt() {
		new ConfirmModal(this.app, "Adopt existing trash",
			"Move existing untracked top-level .trash items into UUID containers. Their full retention period starts now on this device. Original deletion dates, devices and paths are unknown. Technical teplus- folders are skipped. No files are deleted.",
			"Adopt existing items", async () => {
				const count = await this.retention.adopt();
				await this.refresh();
				new Notice(`Adopted ${count} trash items. No files were deleted.`);
			}).open();
	}
	private async open() {
		let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
		if (!leaf) {
			const target = this.app.workspace.getLeftLeaf(false);
			if (!target) return;
			await target.setViewState({ type: VIEW_TYPE, active: true });
			leaf = target;
		}
		await this.refresh();
		await this.app.workspace.revealLeaf(leaf);
	}
	async refresh() {
		await this.trash.refresh();
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE))
			if (leaf.view instanceof TrashExplorerView) await leaf.view.refresh();
	}
}
class PlusSettings extends PluginSettingTab {
	constructor(app: App, private readonly plugin: TrashExplorerPlus) { super(app, plugin); }
	display() {
		const { containerEl: el, plugin: p } = this;
		el.empty();
		el.createEl("h2", { text: "Trash Explorer Plus" });
		el.createEl("p", { text: "Only UUID-managed trash is automatically cleaned. First-seen dates and this device's name stay in vault-specific local storage. Automatic cleanup is off by default." });
		new Setting(el).setName("This device's name").setDesc("Recorded on future deletions; existing entries keep their original device name.")
			.addText(text => text.setValue(p.retention.local.deviceName).onChange(value => {
				p.retention.local.deviceName = value.trim().slice(0, 100) || "Unnamed device";
				p.retention.save();
			}));
		new Setting(el).setName("Automatic cleanup").setDesc(p.cleanupDescription())
			.addToggle(toggle => toggle.setValue(p.settings.enabled).onChange(async value => {
				p.settings.enabled = value; await p.savePreferences();
			}));
		this.numberSetting("Retention in days", "Full days since first observation on this device (1–36500).", p.settings.retentionDays, 1, 36500,
			value => { p.settings.retentionDays = value; });
		this.numberSetting("Check interval in minutes", "While Obsidian is running (1–10080). Also observes incoming synced trash.", p.settings.intervalMinutes, 1, 10080,
			value => { p.settings.intervalMinutes = value; });
		new Setting(el).setName("Cleanup destination").setDesc("System trash has no permanent-delete fallback. On unsupported devices, files remain in .trash.")
			.addDropdown(drop => drop.addOption("system", "System trash").addOption("permanent", "Permanently delete")
				.setValue(p.settings.destination).onChange(async value => {
					p.settings.destination = value === "permanent" ? "permanent" : "system";
					await p.savePreferences(); this.display();
				}));
		new Setting(el).setName("Check after startup").addToggle(toggle => toggle.setValue(p.settings.onStartup).onChange(async value => {
			p.settings.onStartup = value; await p.savePreferences();
		}));
		new Setting(el).setName("Check before quitting").setDesc("Optional best effort; mobile termination and crashes may skip this event.")
			.addToggle(toggle => toggle.setValue(p.settings.onQuit).onChange(async value => {
				p.settings.onQuit = value; await p.savePreferences();
			}));
		new Setting(el).setName("Adopt existing trash").setDesc("Assign fresh deletion IDs to legacy items and start their retention now; requires confirmation.")
			.addButton(button => button.setButtonText("Review adoption…").onClick(() => p.adopt()));
		el.createEl("p", { text: "Disable the original Trash Explorer. Existing trash is never adopted automatically. Shared entry.json files record origin only; they never supply a cleanup timestamp. Use the command palette to refresh or clean expired items manually." });
	}
	private numberSetting(name: string, desc: string, current: number, min: number, max: number, assign: (value: number) => void) {
		new Setting(this.containerEl).setName(name).setDesc(desc).addText(text => {
			text.setValue(String(current)); text.inputEl.type = "number";
			text.inputEl.min = String(min); text.inputEl.max = String(max);
			text.onChange(async value => {
				const number = Number(value);
				if (Number.isInteger(number) && number >= min && number <= max) {
					assign(number); await this.plugin.savePreferences();
				}
			});
		});
	}
}
