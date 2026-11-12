import { Retention, ROOT, type Snapshot } from "./retention";
export const TRASH_ROOT = ROOT;
export type TrashItem = TrashedItem;
export class Trash {
	items: TrashItem[] = [];
	constructor(readonly retention: Retention) {}
	get isEmpty(): boolean { return this.items.length === 0; }
	async refresh(): Promise<void> {
		this.items = (await this.retention.scan()).map(node => new TrashedItem(this, node));
	}
}
class TrashedItem {
	readonly children: TrashedItem[];
	constructor(private readonly trash: Trash, private readonly node: Snapshot) {
		this.children = node.children.map(child => new TrashedItem(trash, child));
	}
	get path() { return this.node.path; }
	get basename() {
		return this.node.originalPath?.split("/").pop() ?? this.node.basename;
	}
	get size() { return this.node.size; }
	get kind() { return this.node.kind; }
	get details(): string {
		if (!this.node.metadata) return "Unmanaged — not automatically deleted";
		const firstSeen = this.node.firstSeenAt ? new Date(this.node.firstSeenAt).toLocaleDateString() : "pending";
		return `First seen here: ${firstSeen} · Deleted by: ${this.node.metadata.deletedByDevice ?? "unknown device (adopted)"}`;
	}
	async restore(): Promise<boolean> {
		const restored = await this.trash.retention.restore(this.node);
		await this.trash.refresh();
		return restored;
	}
	async remove(): Promise<void> {
		await this.trash.retention.remove(this.node);
		await this.trash.refresh();
	}
}
