# Architecture

## Capture and identity

The plugin wraps `DataAdapter.trashLocal()` only. A single queue reserves a cryptographic v4 UUID, creates `.trash/teplus-<UUID>`, moves the payload with `adapter.rename()` and writes `entry.json` last. It does not rewrite note contents or backlinks. A folder is moved as a unit; its individual descendants receive separate local observations. System/permanent-delete preferences and synchronizers using other deletion methods retain native semantics.

Metadata schema 1 contains `id`, `payloadName`, `originalPath`, `deletedByDevice`, `deletedByDeviceId`, `recordedAt` and `source`. ID and container name must agree, paths must be relative and safe, and unknown schemas are unmanaged. `recordedAt` is informational only; adoption time is not claimed to be an original deletion date. An adopted root filename is used as its best-effort restore destination.

## Local observations

Obsidian App loadLocalStorage/saveLocalStorage stores schema 1 state under `trash-explorer-plus:local:v1`, scoped to this vault on this installation. It contains device ID/name and per-payload-path `firstSeenAt` values. Paths include the deletion UUID. Settings go through Plugin loadData/saveData, completely separately.

A complete successful scan adds missing observations, resets future times on clock rollback, prunes absent paths, and persists state before considering expiry. Neither filesystem mtime/ctime nor shared recordedAt determines eligibility. No content hashing is necessary because controlled deletion generations have immutable UUIDs.

## Expiry and actions

Capture, adoption, scans, manual restore/delete and automatic cleanup share one promise queue. Cleanup snapshots the validated tree and rechecks metadata identity and existence before each operation. Individual eligible files go to system trash or permanent removal. Failed system trash has no fallback. Directories are removed non-recursively only when empty and eligible; an old parent cannot recursively remove a younger child. Metadata containers are removed only when their only remaining content is their validated entry.json.

Unknown extra container content remains visible and unmanaged. Failed/incomplete captures, missing metadata, future metadata schemas and legacy trash never become automatically eligible. Explicit adoption converts only ordinary top-level legacy items into fresh generations. The distinct, confirmed manual Empty trash command permanently removes all current trash contents regardless of retention, including unmanaged material; automatic cleanup never invokes it.

## Restore

Managed entries restore to the recorded relative original path; intermediate directories are created. Existing destinations are never overwritten. Remote devices read origin metadata but establish their own retention clocks. Legacy items have only their current trash-relative location. The view hides valid technical wrappers and displays payloads, local first-seen date and deleting device. The original upstream view has a distinct ID, so workspace state is not rewritten.

## Limits

Capture depends on the public local-trash adapter method being used; direct OS changes bypass it. Other deletion wrappers can conflict. Platform support is a target until live tests pass. Desktop guards reject symlinks/junctions before filesystem actions. There is no cross-device transaction or lock, no guaranteed quit hook, no protection against an arbitrary sync service overwriting a UUID payload in place, and no automatic migration of ambiguous technical folders.
