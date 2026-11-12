/** Shared metadata identifies a deletion; its retention age stays strictly device-local. */
export const ROOT = ".trash";
export const PREFIX = "teplus-";
export const LOCAL_KEY = "trash-explorer-plus:local:v1";
export const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export interface Adapter {
	exists(path: string): Promise<boolean>;
	list(path: string): Promise<{ files: string[]; folders: string[] }>;
	stat(path: string): Promise<{ type: "file" | "folder"; size: number } | null>;
	read(path: string): Promise<string>;
	write(path: string, text: string): Promise<void>;
	mkdir(path: string): Promise<void>;
	rename(from: string, to: string): Promise<void>;
	remove(path: string): Promise<void>;
	rmdir(path: string, recursive: boolean): Promise<void>;
	trashSystem(path: string): Promise<boolean>;
}
export interface Metadata {
	version: 1;
	id: string;
	payloadName: string;
	originalPath: string | null;
	deletedByDevice: string | null;
	deletedByDeviceId: string | null;
	recordedAt: string;
	source: "deletion" | "adoption";
}
export interface LocalState {
	version: 1;
	deviceId: string;
	deviceName: string;
	entries: Record<string, { firstSeenAt: number }>;
}
export interface Snapshot {
	path: string;
	basename: string;
	kind: "file" | "folder";
	size: number;
	children: Snapshot[];
	metadata?: Metadata;
	container?: string;
	originalPath?: string;
	firstSeenAt?: number;
}
export interface CleanupResult { removed: number; skipped: number; errors: string[] }
export type Destination = "system" | "permanent";
function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function safePath(path: string): boolean {
	return !!path && !/[\\:]/.test(path) && ![...path].some(char => char.charCodeAt(0) < 32) && !path.startsWith("/") &&
		path.split("/").every(part => part !== "" && part !== "." && part !== "..");
}
function inside(path: string, parent: string): boolean {
	return safePath(path) && path.startsWith(`${parent}/`);
}
export function sourcePath(path: string): boolean {
	return safePath(path) && path !== ROOT && !inside(path, ROOT) &&
		!path.split("/").some(part => part.startsWith("."));
}
export function readLocal(raw: unknown, uuid: () => string, name: string): LocalState {
	if (object(raw) && raw.version !== undefined && raw.version !== 1)
		throw new Error("Unsupported local index version. Automatic cleanup is stopped.");
	const state: LocalState = { version: 1, deviceId: uuid(), deviceName: name, entries: {} };
	if (!object(raw) || raw.version !== 1) return state;
	if (typeof raw.deviceId === "string" && UUID.test(raw.deviceId)) state.deviceId = raw.deviceId;
	if (typeof raw.deviceName === "string" && raw.deviceName.trim()) state.deviceName = raw.deviceName.slice(0, 100);
	if (object(raw.entries)) {
		for (const [path, entry] of Object.entries(raw.entries)) {
			if (inside(path, ROOT) && object(entry) && typeof entry.firstSeenAt === "number" &&
				Number.isFinite(entry.firstSeenAt) && entry.firstSeenAt > 0)
				state.entries[path] = { firstSeenAt: entry.firstSeenAt };
		}
	}
	return state;
}
export function readMetadata(raw: unknown, directory: string): Metadata | undefined {
	if (!object(raw) || raw.version !== 1 || typeof raw.id !== "string" || !UUID.test(raw.id) ||
		directory !== `${ROOT}/${PREFIX}${raw.id}` || typeof raw.payloadName !== "string" ||
		!safePath(raw.payloadName) || raw.payloadName.includes("/") || raw.payloadName === "entry.json" ||
		!(raw.originalPath === null || (typeof raw.originalPath === "string" && sourcePath(raw.originalPath))) ||
		!(raw.deletedByDevice === null || (typeof raw.deletedByDevice === "string" && raw.deletedByDevice.length <= 100)) ||
		!(raw.deletedByDeviceId === null || (typeof raw.deletedByDeviceId === "string" && UUID.test(raw.deletedByDeviceId))) ||
		typeof raw.recordedAt !== "string" || !Number.isFinite(Date.parse(raw.recordedAt)) ||
		(raw.source !== "deletion" && raw.source !== "adoption")) return;
	return raw as unknown as Metadata;
}
export class Retention {
	private tail: Promise<unknown> = Promise.resolve();
	private stopped = false;
	constructor(readonly adapter: Adapter, readonly local: LocalState,
		private readonly persist: (state: LocalState) => void,
		private readonly uuid: () => string, private readonly now: () => number = Date.now) {}
	stop(): void { this.stopped = true; }
	/** Capture, scans, restores and cleanup share a single mutation queue. */
	run<T>(task: () => Promise<T>): Promise<T> {
		const next = this.tail.then(() => {
			if (this.stopped) throw new Error("Trash Explorer Plus has stopped.");
			return task();
		});
		this.tail = next.catch(() => undefined);
		return next;
	}
	save(): void { this.persist(this.local); }
	capture(path: string): Promise<void> {
		return this.run(async () => {
			if (!sourcePath(path)) throw new Error("Refusing an unsafe source or a hidden/configuration path.");
			await this.wrap(path, "deletion");
		});
	}
	private async wrap(path: string, source: Metadata["source"]): Promise<void> {
		if (!(await this.adapter.exists(ROOT))) await this.adapter.mkdir(ROOT);
		const id = this.uuid();
		if (!UUID.test(id)) throw new Error("A secure UUID is required.");
		const container = `${ROOT}/${PREFIX}${id}`;
		if (await this.adapter.exists(container)) throw new Error("Trash ID collision; source left intact.");
		const basename = path.slice(path.lastIndexOf("/") + 1);
		const payloadName = basename === "entry.json" ? "payload-entry.json" : basename;
		const metadata: Metadata = { version: 1, id, payloadName,
			originalPath: source === "deletion" ? path : basename,
			deletedByDevice: source === "deletion" ? this.local.deviceName : null,
			deletedByDeviceId: source === "deletion" ? this.local.deviceId : null,
			recordedAt: new Date(this.now()).toISOString(), source };
		await this.adapter.mkdir(container);
		// Commit metadata last. Failed/interrupted captures remain untracked and recoverable.
		await this.adapter.rename(path, `${container}/${payloadName}`);
		await this.adapter.write(`${container}/entry.json`, JSON.stringify(metadata, null, 2) + "\n");
		// Observe just this payload immediately. Bulk deletions must not rescan the whole
		// trash for every note; the UI refresh is debounced by the plugin.
		await this.node(`${container}/${payloadName}`, new Set(), this.now(), metadata, container, metadata.originalPath ?? payloadName);
		this.save();
	}
	adopt(): Promise<number> {
		return this.run(async () => {
			if (!(await this.adapter.exists(ROOT))) return 0;
			const listing = await this.list(ROOT);
			let count = 0;
			for (const path of [...listing.files, ...listing.folders]) {
				// Never re-adopt pending sync, interrupted or unknown-schema containers.
				if (path.slice(ROOT.length + 1).startsWith(PREFIX)) continue;
				await this.wrap(path, "adoption");
				count++;
			}
			await this.scanInternal();
			return count;
		});
	}
	scan(): Promise<Snapshot[]> { return this.run(() => this.scanInternal()); }
	private async list(path: string) {
		const listing = await this.adapter.list(path);
		for (const child of [...listing.files, ...listing.folders]) {
			if (!inside(child, path) || child.slice(path.length + 1).includes("/"))
				throw new Error("Adapter returned an invalid child path; cleanup stopped.");
		}
		return listing;
	}
	private async metadata(container: string): Promise<Metadata | undefined> {
		try { return readMetadata(JSON.parse(await this.adapter.read(`${container}/entry.json`)), container); }
		catch { return undefined; }
	}
	private async scanInternal(): Promise<Snapshot[]> {
		const nodes: Snapshot[] = [];
		const seen = new Set<string>();
		const now = this.now();
		if (await this.adapter.exists(ROOT)) {
			const listing = await this.list(ROOT);
			for (const path of [...listing.folders, ...listing.files].sort()) {
				const meta = listing.folders.includes(path) ? await this.metadata(path) : undefined;
				if (meta) {
					const payload = `${path}/${meta.payloadName}`;
					if (await this.adapter.exists(payload))
						nodes.push(await this.node(payload, seen, now, meta, path, meta.originalPath ?? meta.payloadName));
					const contents = await this.list(path);
					for (const extra of [...contents.files, ...contents.folders]) {
						if (extra !== payload && extra !== `${path}/entry.json`)
							nodes.push(await this.node(extra, seen, now));
					}
				} else nodes.push(await this.node(path, seen, now));
			}
		}
		// Only a complete successful scan prunes missing observations.
		for (const path of Object.keys(this.local.entries)) if (!seen.has(path)) delete this.local.entries[path];
		this.save();
		return nodes;
	}
	private async node(path: string, seen: Set<string>, now: number, metadata?: Metadata,
		container?: string, originalPath?: string): Promise<Snapshot> {
		if (!inside(path, ROOT)) throw new Error("Path outside trash.");
		const stat = await this.adapter.stat(path);
		if (!stat) throw new Error("Trash changed during scan; retry later.");
		const result: Snapshot = { path, basename: path.slice(path.lastIndexOf("/") + 1),
			kind: stat.type, size: stat.size, children: [], metadata, container, originalPath };
		if (metadata) {
			seen.add(path);
			let entry = this.local.entries[path];
			if (!entry || entry.firstSeenAt > now) entry = this.local.entries[path] = { firstSeenAt: now };
			result.firstSeenAt = entry.firstSeenAt;
		}
		if (stat.type === "folder") {
			const listing = await this.list(path);
			for (const child of [...listing.folders, ...listing.files].sort()) {
				const relative = child.slice(path.length + 1);
				result.children.push(await this.node(child, seen, now, metadata, container,
					originalPath ? `${originalPath}/${relative}` : undefined));
			}
		}
		return result;
	}
	cleanup(days: number, destination: Destination): Promise<CleanupResult> {
		return this.run(async () => {
			if (!Number.isInteger(days) || days < 1 || days > 36500 || !["system", "permanent"].includes(destination))
				throw new Error("Invalid retention settings.");
			const nodes = await this.scanInternal();
			const result: CleanupResult = { removed: 0, skipped: 0, errors: [] };
			const cutoff = this.now() - days * DAY;
			const visit = async (node: Snapshot) => {
				for (const child of node.children) await visit(child);
				if (this.stopped || !node.metadata || node.firstSeenAt === undefined || node.firstSeenAt > cutoff) return;
				try {
					if (!(await this.sameEntry(node))) { result.skipped++; return; }
					if (node.kind === "folder") {
						const listing = await this.list(node.path);
						// Never recursively expire folders: younger/unseen children protect them.
						if (listing.files.length || listing.folders.length) return;
						await this.adapter.rmdir(node.path, false);
					} else {
						if (destination === "system") {
							if (!(await this.adapter.trashSystem(node.path))) { result.skipped++; return; }
						} else await this.adapter.remove(node.path);
						result.removed++;
					}
					delete this.local.entries[node.path];
					this.save();
				} catch (error) { result.errors.push(`${node.path}: ${String(error)}`); }
			};
			for (const node of nodes) await visit(node);
			for (const node of nodes) if (node.container) await this.removeEmptyContainer(node.container);
			await this.scanInternal();
			return result;
		});
	}
	private async sameEntry(node: Snapshot): Promise<boolean> {
		if (!node.container || !node.metadata) return false;
		const payload = `${node.container}/${node.metadata.payloadName}`;
		if (node.path !== payload && !inside(node.path, payload)) return false;
		const current = await this.metadata(node.container);
		return !!current && JSON.stringify(current) === JSON.stringify(node.metadata) && await this.adapter.exists(node.path);
	}
	private async removeEmptyContainer(container: string): Promise<void> {
		if (!(await this.adapter.exists(container))) return;
		const meta = await this.metadata(container);
		if (!meta) return;
		const listing = await this.list(container);
		if (!listing.folders.length && listing.files.length === 1 && listing.files[0] === `${container}/entry.json`) {
			await this.adapter.remove(`${container}/entry.json`);
			await this.adapter.rmdir(container, false);
		}
	}
	restore(node: Snapshot): Promise<boolean> {
		return this.run(async () => {
			if (!inside(node.path, ROOT)) throw new Error("Path outside trash.");
			if (node.metadata && !(await this.sameEntry(node))) throw new Error("Trash entry changed; refresh first.");
			const target = node.originalPath ?? node.path.slice(ROOT.length + 1);
			if (!sourcePath(target)) throw new Error("Unsafe restore destination; recover this item manually.");
			if (await this.adapter.exists(target)) return false;
			const segments = target.split("/");
			for (let i = 1; i < segments.length; i++) {
				const directory = segments.slice(0, i).join("/");
				if (!(await this.adapter.exists(directory))) await this.adapter.mkdir(directory);
			}
			await this.adapter.rename(node.path, target);
			if (node.container) await this.removeEmptyContainer(node.container);
			await this.scanInternal();
			return true;
		});
	}
	remove(node: Snapshot): Promise<void> {
		return this.run(async () => {
			if (!inside(node.path, ROOT)) throw new Error("Path outside trash.");
			if (node.metadata && !(await this.sameEntry(node))) throw new Error("Trash entry changed; refresh first.");
			if (node.kind === "folder") await this.adapter.rmdir(node.path, true);
			else await this.adapter.remove(node.path);
			if (node.container) await this.removeEmptyContainer(node.container);
			await this.scanInternal();
		});
	}
	/** Explicitly confirmed manual emptying retains the original plugin's behavior. */
	empty(): Promise<void> {
		return this.run(async () => {
			if (!(await this.adapter.exists(ROOT))) return;
			const listing = await this.list(ROOT);
			for (const path of listing.files) await this.adapter.remove(path);
			for (const path of listing.folders) await this.adapter.rmdir(path, true);
			await this.scanInternal();
		});
	}
}
