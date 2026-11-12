import { MemoryAdapter } from "./test-adapter";
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { DAY, Retention, readLocal, readMetadata, type LocalState } from "./retention";

export function fixture(adapter = new MemoryAdapter(), name = "Desktop") {
	let clock = Date.UTC(2026, 0, 1);
	let saved: LocalState | undefined;
	const local = readLocal(null, randomUUID, name);
	const engine = new Retention(adapter, local, value => { saved = structuredClone(value); }, randomUUID, () => clock);
	return { adapter, local, engine, advance: (days: number) => { clock += days * DAY; },
		time: () => clock, saved: () => saved };
}
describe("generation identity and independent devices", () => {
	test("same-name, same-content new deletion cannot inherit an offline device's expired observation", async () => {
		const a = fixture(); const b = fixture(a.adapter, "Mobile");
		await a.adapter.write("same.md", "identical bytes");
		await a.engine.capture("same.md");
		const [old] = await b.engine.scan();
		a.advance(61); b.advance(61);
		expect((await a.engine.cleanup(60, "permanent")).removed).toBe(1);
		// B did not scan the disappearance. Reuse the exact same original filename AND bytes.
		await a.adapter.write("same.md", "identical bytes");
		await a.engine.capture("same.md");
		expect(b.local.entries[old.path]).toBeDefined();
		expect((await b.engine.cleanup(60, "permanent")).removed).toBe(0);
		const [fresh] = await b.engine.scan();
		expect(fresh.path).not.toBe(old.path);
		expect(fresh.firstSeenAt).toBe(b.time());
		expect(b.local.entries[old.path]).toBeUndefined();
	});
	test("each device starts on first observation, not shared deletion time", async () => {
		const a = fixture(); const b = fixture(a.adapter, "Mobile");
		await a.adapter.write("note.md", "hello"); await a.engine.capture("note.md");
		b.advance(59); await b.engine.scan(); b.advance(2);
		expect((await b.engine.cleanup(60, "permanent")).removed).toBe(0);
		b.advance(58); expect((await b.engine.cleanup(60, "permanent")).removed).toBe(1);
	});
	test("non-synced trash stays independent", async () => {
		const a = fixture(); const b = fixture();
		await a.adapter.write("same.md", "a"); await a.engine.capture("same.md"); a.advance(61);
		await b.adapter.write("same.md", "b"); await b.engine.capture("same.md");
		await a.engine.cleanup(60, "permanent");
		expect((await b.engine.scan())[0].firstSeenAt).toBe(b.time());
	});
	test("restoring and deleting again gives a new ID and original destination", async () => {
		const f = fixture(); await f.adapter.mkdir("Notes"); await f.adapter.write("Notes/n.md", "n");
		await f.engine.capture("Notes/n.md"); const [old] = await f.engine.scan();
		expect(await f.engine.restore(old)).toBe(true);
		expect(await f.adapter.read("Notes/n.md")).toBe("n");
		f.advance(61); await f.engine.capture("Notes/n.md");
		expect((await f.engine.scan())[0].metadata?.id).not.toBe(old.metadata?.id);
		expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
	});
	test("metadata retains deleting device and can restore on another device", async () => {
		const a = fixture(); const b = fixture(a.adapter, "Mobile");
		await a.adapter.mkdir("Notes"); await a.adapter.write("Notes/n.md", "n"); await a.engine.capture("Notes/n.md");
		const [node] = await b.engine.scan();
		expect(node.metadata?.deletedByDevice).toBe("Desktop");
		expect(node.metadata?.deletedByDeviceId).toBe(a.local.deviceId);
		expect(await b.engine.restore(node)).toBe(true);
		expect(await a.adapter.read("Notes/n.md")).toBe("n");
	});
});
describe("safe retention and recovery", () => {
	test("60 days is a full duration; lost local state starts again", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); await f.engine.capture("n.md");
		f.advance(59.99); expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
		const reset = new Retention(f.adapter, readLocal(null, randomUUID, "Reset"), () => {}, randomUUID, f.time);
		f.advance(1); expect((await reset.cleanup(60, "permanent")).removed).toBe(0);
	});
	test("legacy items are protected until explicit adoption with fresh age", async () => {
		const f = fixture(); await f.adapter.mkdir(".trash"); await f.adapter.write(".trash/old.md", "old");
		await f.engine.scan(); f.advance(500);
		expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
		expect(await f.engine.adopt()).toBe(1);
		const [node] = await f.engine.scan();
		expect(node.metadata?.deletedByDevice).toBeNull(); expect(node.firstSeenAt).toBe(f.time());
		expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
		expect(await f.engine.restore(node)).toBe(true); expect(await f.adapter.read("old.md")).toBe("old");
	});
	test("unavailable system trash never falls back to permanent deletion", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); await f.engine.capture("n.md");
		f.advance(60); f.adapter.systemAvailable = false;
		expect(await f.engine.cleanup(60, "system")).toEqual({ removed: 0, skipped: 1, errors: [] });
		expect((await f.engine.scan()).length).toBe(1);
		f.adapter.systemAvailable = true;
		expect((await f.engine.cleanup(60, "system")).removed).toBe(1);
		expect(f.adapter.system.length).toBe(1);
	});
	test("young children protect old folders from recursive deletion", async () => {
		const f = fixture(); await f.adapter.mkdir("Folder"); await f.adapter.write("Folder/old.md", "old");
		await f.engine.capture("Folder"); const [folder] = await f.engine.scan();
		f.advance(61); await f.adapter.write(folder.path + "/young.md", "young");
		expect((await f.engine.cleanup(60, "permanent")).removed).toBe(1);
		expect(await f.adapter.read(folder.path + "/young.md")).toBe("young");
		f.advance(60); await f.engine.cleanup(60, "permanent");
		expect((await f.engine.scan()).length).toBe(0);
	});
	test("metadata arriving before payload starts no premature age", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); await f.engine.capture("n.md");
		const [node] = await f.engine.scan(); const payload = await f.adapter.read(node.path);
		await f.adapter.remove(node.path); await f.engine.scan(); f.advance(100);
		expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
		await f.adapter.write(node.path, payload);
		expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
	});
	test("payload arriving before metadata is unmanaged until validated", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); await f.engine.capture("n.md");
		const [node] = await f.engine.scan(); const file = node.container + "/entry.json";
		const metadata = await f.adapter.read(file); await f.adapter.remove(file); await f.engine.scan();
		f.advance(100); await f.adapter.write(file, metadata);
		expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
	});
	test("failed metadata writes preserve payload as unmanaged", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); f.adapter.failWrite = true;
		await expect(f.engine.capture("n.md")).rejects.toThrow("write failed");
		f.advance(100); expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
		expect([...f.adapter.nodes.values()]).toContain("n");
		expect(await f.engine.adopt()).toBe(0);
	});
	test("delete failures preserve index for retry", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); await f.engine.capture("n.md"); f.advance(60);
		f.adapter.failRemove = true;
		expect((await f.engine.cleanup(60, "permanent")).errors.length).toBe(1);
		expect(Object.keys(f.saved()!.entries).length).toBe(1);
		f.adapter.failRemove = false; expect((await f.engine.cleanup(60, "permanent")).removed).toBe(1);
	});
	test("restore conflicts never overwrite live notes", async () => {
		const f = fixture(); await f.adapter.write("n.md", "old"); await f.engine.capture("n.md");
		await f.adapter.write("n.md", "new"); expect(await f.engine.restore((await f.engine.scan())[0])).toBe(false);
		expect(await f.adapter.read("n.md")).toBe("new");
	});
	test("corrupt or newer metadata is unmanaged; unknown local versions fail closed", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); await f.engine.capture("n.md");
		const [node] = await f.engine.scan();
		await f.adapter.write(node.container + "/entry.json", JSON.stringify({ ...node.metadata, version: 99 }));
		f.advance(100); expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
		expect(() => readLocal({ version: 99 }, randomUUID, "test")).toThrow("Unsupported");
		expect(readMetadata({ ...node.metadata, originalPath: "../outside" }, node.container!)).toBeUndefined();
	});
	test("clock rollback resets future observations conservatively", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); await f.engine.capture("n.md");
		f.advance(-5); const [node] = await f.engine.scan(); expect(node.firstSeenAt).toBe(f.time());
		expect((await f.engine.cleanup(60, "permanent")).removed).toBe(0);
	});
	test("concurrent same-name captures and cleanup use a serialized queue", async () => {
		const f = fixture(); await f.adapter.mkdir("A"); await f.adapter.mkdir("B");
		await f.adapter.write("A/n.md", "a"); await f.adapter.write("B/n.md", "b");
		await Promise.all([f.engine.capture("A/n.md"), f.engine.capture("B/n.md"), f.engine.cleanup(60, "permanent")]);
		const nodes = await f.engine.scan(); expect(nodes.length).toBe(2);
		expect(nodes[0].metadata?.id).not.toBe(nodes[1].metadata?.id);
	});
	test("unknown extra container files are never automatically deleted", async () => {
		const f = fixture(); await f.adapter.write("n.md", "n"); await f.engine.capture("n.md");
		const [node] = await f.engine.scan(); await f.adapter.write(node.container + "/extra.md", "extra");
		f.advance(100); expect((await f.engine.cleanup(60, "permanent")).removed).toBe(1);
		expect(await f.adapter.read(node.container + "/extra.md")).toBe("extra");
	});
	test("configuration paths and path traversal cannot be captured", async () => {
		const f = fixture();
		for (const path of [".obsidian/config.json", "../outside", ".trash/n.md", "/absolute", "C:/outside"])
			await expect(f.engine.capture(path)).rejects.toThrow("Refusing");
	});
});
