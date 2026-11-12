# Trash Explorer Plus

Explore, restore and optionally expire Obsidian trash, with a retention clock on each device.

An independent MIT-licensed extension of [Trash Explorer by Per Mortensen](https://github.com/proog/obsidian-trash-explorer), developed by **Committed Sins — Michael J. Stallinger**. This is not an official upstream release.

**Development preview 0.1.0.** Automatic cleanup is **off** by default. Desktop/mobile live validation is pending. Do not enable the original Trash Explorer and Plus together.

## What Plus adds

- Configurable retention, initially 60 days, measured from first observation on each device.
- Optional startup, interval and best-effort quit cleanup; manual cleanup with confirmation.
- System trash (default) or explicit permanent deletion. An unavailable system trash leaves files in place.
- A fresh UUID container for every deletion, including same-name/same-content notes deleted again.
- Shared, versioned `entry.json` origin metadata with deleting device name/ID and original path.
- Device-local first-seen index, device identity and device name using Obsidian vault-specific local storage.
- Original-path restore, including on another device that received the payload and its metadata.
- Explicit adoption of legacy `.trash` items, assigning fresh IDs and starting a full retention period now.
- Protection for younger folder contents, incomplete sync, invalid metadata and unmanaged material.

Set **Files and links → Deleted files → Move to Obsidian trash**. Other deletion settings retain their native behavior. New ordinary vault items sent through the adapter's public `trashLocal()` method are moved to a fresh UUID container. Standard system-trash and permanent-delete operations are not intercepted. Hidden/configuration paths fall back to Obsidian's native trash and remain unmanaged.

The plugin wraps the local-trash adapter method while loaded and restores the original method on unload when still owned. Other plugins that replace deletion methods can conflict. Direct filesystem deletions, native deletion while Plus is disabled and deletion paths bypassing this method cannot be captured. Such legacy items remain visible and are never automatically adopted or expired.

## Mixed sync setups

```text
.trash/
  teplus-<unique deletion UUID>/
    entry.json
    My note.md
```

The entry records origin, not retention authority. Devices that sync `.trash` may see the same deletion at different times and start independent full retention periods. Devices excluding `.trash` maintain their own unrelated trash. There is no shared mutable index and no merge of device clocks. Cleanup on one device may propagate through your sync service; later cleanup on another device is harmless.

An offline device can retain an old index after a deletion was cleaned elsewhere. A later same-name deletion lives in a different UUID container, so it cannot inherit the old observation—even if the note bytes are identical. The UUID is generated at capture/adoption, not inferred during later scanning. Payloads within a UUID container are treated as one immutable deletion generation: do not manually replace files inside an existing container or reuse its UUID. Missing/newly arriving descendants get fresh observations.

Sync the entire container, including `entry.json`, if you sync `.trash`. Missing/invalid metadata protects the payload from automatic cleanup; missing payload creates no age record. A sync service that cannot propagate deletions may resurrect old entries: configure deletion propagation separately. The plugin does not manage remote history or the OS recycle bin's own retention.

## Setup

1. Copy `main.js`, `manifest.json`, `styles.css` to `.obsidian/plugins/trash-explorer-plus/`, or install a published preview through BRAT.
2. Disable **Trash Explorer**, then enable **Trash Explorer Plus**. Restart/reload Obsidian after changing the on-disk activation list externally.
3. Set this device's display name in settings. Its UUID identity is stable locally; names can change without affecting existing deletion records.
4. Test deletion and restoration with disposable notes before enabling automatic cleanup.
5. Optionally run **Adopt existing trash for retention**. This moves legacy items, deletes nothing and starts retention now. Old deletion time/device are unknown; legacy original folders cannot be reconstructed, so adoption restores to the vault root. Technical `teplus-` folders are skipped.
6. Choose retention/destination and enable automatic cleanup when ready.

The palette also provides **Show trash explorer**, **Refresh trash index**, and **Clean expired trash now**. Manual expiry cleanup requires confirmation even when automatic cleanup is disabled. Individual permanent deletion retains the upstream confirmation. The separate **Empty trash** command preserves the upstream behavior: after explicit confirmation it permanently removes ALL current trash contents, including unmanaged and incomplete entries, regardless of retention or destination settings.

## Storage and recovery

- Minimum Obsidian: **1.8.7**; desktop and mobile targets.
- Synced `data.json`: cleanup preferences only. Enabling cleanup or changing its destination applies wherever these preferences sync.
- Vault-local Obsidian storage key `trash-explorer-plus:local:v1`: device ID/name and first-seen observations. This is not a vault JSON file and is not synchronized by ordinary vault file sync.
- Shared `.trash/teplus-<UUID>/entry.json`: versioned JSON with origin metadata, no local retention clock. Device names and original paths travel with this file.
- Losing local storage starts full observation periods again. Clock rollback resets future observations conservatively. A forward clock jump can expire items earlier in real elapsed time; a trustworthy local clock is required.
- Invalid/future metadata stays unmanaged; unsupported local-index versions prevent startup rather than overwriting them. Metadata is written after the payload move, so interruption cannot make an incomplete capture eligible.
- If capture fails after moving a payload, the original file remains inside its UUID folder. Recover it manually through the view or filesystem; do not delete technical folders assuming they are empty.
- Desktop symlinks/junctions are refused, including descendants. No file contents are hashed or copied to the index.

Quit cleanup is best effort only. Closed/mobile-suspended apps do no scheduled work. Startup and interval checks handle subsequent eligibility. File-based sync has no global transaction: UUID generation avoids name-reuse confusion, but does not provide distributed locking against arbitrary manual edits or competing restore operations.

## Development

```sh
npm ci
npm run check
npm run deploy
```

Deployment uses `OBSIDIAN_VAULT` or ignored `.env.local` and copies only the three artifacts, preserving settings and activation. See [architecture](docs/architecture.md), [validation](docs/validation.md), [roadmap](docs/roadmap.md) and [third-party notices](THIRD_PARTY_NOTICES.md).

The inherited Playwright harness requires a separately configured, unpacked Obsidian and disposable `e2e-vault`; it is not run against a personal vault. Automated tests do not establish live desktop/mobile behavior.
