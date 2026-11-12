import { safePath, type Adapter } from "./retention";

/** Guard all accessed paths, including descendants of explicitly removed folders. */
export function guardedAdapter(adapter: Adapter, validate: (path: string) => Promise<void>): Adapter {
	const tree = async (path: string): Promise<void> => {
		if (!safePath(path)) throw new Error("Invalid adapter path.");
		await validate(path);
		if ((await adapter.stat(path))?.type !== "folder") return;
		const listing = await adapter.list(path);
		for (const child of [...listing.files, ...listing.folders]) {
			if (!child.startsWith(`${path}/`) || child.slice(path.length + 1).includes("/"))
				throw new Error("Invalid adapter child path.");
			await tree(child);
		}
	};
	return {
		exists: async path => { await validate(path); return adapter.exists(path); },
		list: async path => { await validate(path); return adapter.list(path); },
		stat: async path => { await validate(path); return adapter.stat(path); },
		read: async path => { await validate(path); return adapter.read(path); },
		write: async (path, text) => { await validate(path); return adapter.write(path, text); },
		mkdir: async path => { await validate(path); return adapter.mkdir(path); },
		rename: async (from, to) => { await tree(from); await validate(to); return adapter.rename(from, to); },
		remove: async path => { await validate(path); return adapter.remove(path); },
		rmdir: async (path, recursive) => { await tree(path); return adapter.rmdir(path, recursive); },
		trashSystem: async path => { await tree(path); return adapter.trashSystem(path); },
	};
}

/** Called only for desktop filesystem vaults. Dynamic imports keep mobile startup Node-free. */
export async function desktopPathGuard(base: string): Promise<(path: string) => Promise<void>> {
	const fs = await import("node:fs/promises");
	const paths = await import("node:path");
	return async path => {
		if (!safePath(path)) throw new Error("Invalid adapter path.");
		const segments = path.split("/");
		for (let i = 0; i <= segments.length; i++) {
			const target = paths.join(base, ...segments.slice(0, i));
			try {
				if ((await fs.lstat(target)).isSymbolicLink())
					throw new Error("Symbolic links/junctions are not managed by Trash Explorer Plus.");
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") break;
				throw error;
			}
		}
	};
}
