import { mkdtemp, mkdir, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { desktopPathGuard, guardedAdapter } from "./adapter";
import { MemoryAdapter } from "./test-adapter";

test("desktop guard refuses junctions/symlinks before traversing trash", async () => {
	const root = await mkdtemp(path.join(os.tmpdir(), "teplus-guard-"));
	const inTemp = root.startsWith(path.join(os.tmpdir(), "teplus-guard-"));
	expect(inTemp).toBe(true);
	try {
		await mkdir(path.join(root, "vault")); await mkdir(path.join(root, "outside"));
		await symlink(path.join(root, "outside"), path.join(root, "vault", ".trash"), "junction");
		const guard = await desktopPathGuard(path.join(root, "vault"));
		await expect(guard(".trash/file.md")).rejects.toThrow("Symbolic links");
		await expect(guard("../outside")).rejects.toThrow("Invalid");
		await expect(guard("Notes/new.md")).resolves.toBeUndefined();
	} finally {
		if (inTemp) await rm(root, { recursive: true, force: true });
	}
});
test("recursive manual folder deletion validates every descendant first", async () => {
	const memory = new MemoryAdapter(); await memory.mkdir(".trash");
	await memory.mkdir(".trash/folder"); await memory.write(".trash/folder/link", "protected");
	const adapter = guardedAdapter(memory, async candidate => {
		if (candidate.endsWith("/link")) throw Error("link");
	});
	await expect(adapter.rmdir(".trash/folder", true)).rejects.toThrow("link");
	 expect(await memory.read(".trash/folder/link")).toBe("protected");
});
