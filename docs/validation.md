# Validation

Automated checks: TypeScript/Svelte diagnostics, ESLint, unit tests and production build via `npm run check`. Retention tests use synthetic adapters with no filesystem timestamps. They cover same-name/same-content reuse after cleanup while a second device retains its old index, independent observation ages, excluded trash, restore/re-delete, device attribution, legacy adoption, partial sync in both arrival orders, corrupt/unknown metadata, lost local state, folder children, failures, concurrent local mutations and unavailable system trash. A mocked plugin lifecycle checks hook registration/native fallback/unload and local storage; desktop guards are also checked against a real temporary symlink/junction. These are not live Obsidian tests.

Live desktop and mobile validation remains pending. Do not run destructive acceptance tests on real notes.

## Manual acceptance in a disposable vault

1. Set native deletion to Obsidian trash, disable the original plugin, enable Plus with cleanup off. Set a device name.
2. Delete a disposable note in a subfolder, an attachment and a folder. Confirm fresh UUID containers and correct device/path display. Restore them to their original paths; verify existing destinations are not overwritten.
3. Delete a disposable note twice with the same filename and contents, restoring or cleaning the first generation between deletions. Confirm different IDs and fresh local ages.
4. With `.trash` synchronized, receive a deletion on device B later. Verify its displayed first-seen date is local and origin remains device A. Repeat with `.trash` excluded on B.
5. Receive entry metadata before payload and payload before metadata. No incomplete entry may be cleaned. Verify younger files protect an old folder.
6. On a platform without system trash, choose that destination and confirm expired files remain. Choose permanent deletion only for disposable fixtures.
7. Test startup, hourly interval and optional quit checks after enabling automatic cleanup. Mobile force termination must not be required for correctness.
8. Adopt a disposable legacy note and folder. Confirm no deletion, fresh first-seen dates and root fallback restore.
9. Disable/reload Plus and confirm the original local-trash method is restored. Native deletion should produce unmanaged trash while Plus is disabled.

Never change device clocks to accelerate tests in a real vault. Unit tests inject a clock for expiry boundaries.

## Initial automated result

2026-11-12: 32 tests pass; Svelte/TypeScript checks, ESLint and production build pass. Deployment artifacts were compared by SHA-256. No live Obsidian tests, real-trash adoption or real expiry were performed. Production dependency audit reports zero vulnerabilities; the development toolchain still reports seven moderate advisories after removing the inherited critical/high dependency findings.
