import { afterEach, describe, expect, test, vi } from "vitest";
import type { App, PluginManifest } from "obsidian";
import { MemoryAdapter } from "./test-adapter";
import { LOCAL_KEY } from "./retention";

vi.mock("obsidian", () => ({
	Platform: { isDesktopApp: false, isMobileApp: true },
	FileSystemAdapter: class {},
	Notice: class {},
	Plugin: class {
		callbacks: (() => void)[] = [];
		constructor(readonly app: unknown) {}
		loadData() { return Promise.resolve(null); }
		register(callback: () => void) { this.callbacks.push(callback); }
		registerEvent() {}
		registerView() {}
		addRibbonIcon() {}
		addCommand() {}
		addSettingTab() {}
	},
	ItemView: class {}, Modal: class {}, PluginSettingTab: class {}, Setting: class {},
}));
vi.mock("./view", () => ({ ConfirmModal: class {}, TrashExplorerView: class {}, VIEW_TYPE: "trash-explorer-plus" }));
import TrashExplorerPlus from "./main";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("plugin wiring", () => {
	test("local-trash hook assigns IDs and keeps state outside shared settings", async () => {
		vi.useFakeTimers(); vi.stubGlobal("window", globalThis);
		const adapter = Object.assign(new MemoryAdapter(), { trashLocal: vi.fn<(path: string) => Promise<void>>(async () => {}) });
		const original = adapter.trashLocal;
		const local = new Map<string, unknown>();
		const app = {
			vault: { adapter, on: vi.fn() },
			workspace: { getLeavesOfType: () => [], on: vi.fn(), onLayoutReady: vi.fn(), detachLeavesOfType: vi.fn() },
			loadLocalStorage: (key: string) => local.get(key),
			saveLocalStorage: (key: string, value: unknown) => local.set(key, structuredClone(value)),
		};
		const plugin = new TrashExplorerPlus(app as unknown as App, {} as PluginManifest);
		await plugin.onload();
		await adapter.write("Note.md", "hello");
		await adapter.trashLocal("Note.md");
		expect(original).not.toHaveBeenCalled();
		expect(await adapter.exists("Note.md")).toBe(false);
		const [node] = await plugin.retention.scan();
		expect(node.metadata?.originalPath).toBe("Note.md");
		expect(node.metadata?.deletedByDevice).toMatch(/^Mobile-/);
		expect(local.has(LOCAL_KEY)).toBe(true);
		expect(plugin.settings.enabled).toBe(false);
		// Hidden/config paths retain the native behavior and cannot become managed accidentally.
		await adapter.trashLocal(".obsidian/config.json");
		expect(original).toHaveBeenCalledWith(".obsidian/config.json");
		plugin.onunload();
		// Simulate Obsidian Component's registered cleanup callbacks.
		for (const callback of (plugin as unknown as { callbacks: (() => void)[] }).callbacks) callback();
		expect(adapter.trashLocal).toBe(original);
	});
});
