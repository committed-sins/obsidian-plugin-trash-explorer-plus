# Roadmap

- [x] Independent plugin identity and upstream attribution.
- [x] Unique deletion generations, shared origin metadata and local retention index.
- [x] Configurable startup/interval/quit cleanup and explicit legacy adoption.
- [x] System trash with no permanent fallback, guarded folder cleanup and restore.
- [ ] Live desktop and mobile validation with mixed `.trash` sync configurations.
- [ ] First public preview release and BRAT verification.
- [ ] Community plugin submission after preview feedback.

Upstream PR #14 (https://github.com/proog/obsidian-trash-explorer/pull/14) informed requirements for original-path restoration. Its filename-keyed index is not used: Plus independently implements UUID containers to prevent stale-age reuse. No code or commits from that PR have been incorporated.
