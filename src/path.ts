/** Vault paths use forward slashes; no Node dependency on mobile. */
export const basename = (path: string) => path.replace(/\/$/, "").split("/").pop() || path;
export const dirname = (path: string) => {
	const clean = path.replace(/\/$/, "");
	const index = clean.lastIndexOf("/");
	return index < 0 ? "." : clean.slice(0, index) || "/";
};
