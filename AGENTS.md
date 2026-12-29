# Contributor instructions

- Sign every Git commit with the configured backend/key, and verify its signature. Never bypass signing. Leave files uncommitted if signing fails; do not rewrite commits because verifier/trust configuration is missing.
- Write commit messages in English.
- Run `npm ci` and `npm run check`. Keep production runtime Node-free on mobile; desktop filesystem guards load only on desktop.
- Preserve upstream attribution and MIT notices. This is an independent fork, not an official Trash Explorer release.
- Retention observations and device identity must stay local via vault-specific Obsidian local storage. Shared metadata must never supply a cleanup age.
- Each deletion/adoption receives a fresh UUID before moving its payload. Never identify a deletion by basename, content hash or filesystem timestamps.
- Automatically clean only validated UUID-managed entries. Leave legacy, corrupt, unknown-schema and incomplete entries protected. No permanent-delete fallback when system trash fails.
- Never recursively expire a folder. Expire individually observed files, then remove only empty directories.
- Serialize local mutations. Preserve payloads on failures. Unknown schemas stop cleanup or remain unmanaged.
- Deploy only to an explicitly authorized vault through `OBSIDIAN_VAULT` or ignored `.env.local`. Deployment copies artifacts only; settings and activation are separate, deliberate changes.
- Real vault cleanup, adoption and desktop/mobile testing are separate from deployment. Never perform these implicitly to test the plugin.
- Name branches created by AI tools `<tool>/<topic>`: the tool's own prefix, then two to four English words in kebab-case that say what the work is about, such as `save-backup`. Rename generated names such as `<tool>/project-thread-x7k2p9` before the first push.
