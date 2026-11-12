import type { Adapter } from "./retention";

/** In-memory adapter with no filesystem timestamps, proving retention cannot use them. */
export class MemoryAdapter implements Adapter {
	nodes = new Map<string, string | null>();
	systemAvailable = true;
	system: string[] = [];
	failWrite = false;
	failRemove = false;
	async exists(path: string) { return this.nodes.has(path); }
	async mkdir(path: string) {
		if (this.nodes.has(path)) throw Error("exists");
		this.nodes.set(path, null);
	}
	async write(path: string, text: string) { if (this.failWrite) throw Error("write failed"); this.nodes.set(path, text); }
	async read(path: string) {
		const value = this.nodes.get(path);
		if (typeof value !== "string") throw Error("missing");
		return value;
	}
	async stat(path: string) {
		if (!this.nodes.has(path)) return null;
		const content = this.nodes.get(path);
		return { type: content === null ? "folder" as const : "file" as const, size: content?.length ?? 0 };
	}
	async list(path: string) {
		const listing = { files: [] as string[], folders: [] as string[] };
		for (const [child, value] of this.nodes) {
			if (child.startsWith(path + "/") && !child.slice(path.length + 1).includes("/"))
				(value === null ? listing.folders : listing.files).push(child);
		}
		return listing;
	}
	async rename(from: string, to: string) {
		if (!this.nodes.has(from) || this.nodes.has(to)) throw Error("rename conflict");
		for (const [path, value] of [...this.nodes]) if (path === from || path.startsWith(from + "/")) {
			this.nodes.delete(path); this.nodes.set(to + path.slice(from.length), value);
		}
	}
	async remove(path: string) { if (this.failRemove) throw Error("remove failed"); this.nodes.delete(path); }
	async rmdir(path: string, recursive: boolean) {
		const children = [...this.nodes.keys()].filter(child => child.startsWith(path + "/"));
		if (!recursive && children.length) throw Error("not empty");
		for (const child of children) this.nodes.delete(child);
		this.nodes.delete(path);
	}
	async trashSystem(path: string) {
		if (!this.systemAvailable) return false;
		this.system.push(path); await this.remove(path); return true;
	}
}
