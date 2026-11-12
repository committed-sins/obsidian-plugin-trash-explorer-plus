# Third-party notices

Trash Explorer Plus is derived from **Trash Explorer** by **Per Mortensen (proog)**:
https://github.com/proog/obsidian-trash-explorer

Upstream baseline: `740b810e9eb6f6c997138b94ca39e6d0b84ff98a` (1.2.4), retained in Git history. The original MIT license and copyright are preserved in LICENSE. Retained portions include the Svelte tree/search/item UI, confirmation/view scaffolding, formatting utilities and development harness.

Plus changes: distinct plugin/repository/view identities; independently implemented retention engine, UUID containers, origin metadata, device-local storage, safe cleanup/restoration/adoption, settings, desktop filesystem guards, tests and deployment/documentation. Upstream PR #14 is acknowledged as related work; its implementation has not been copied or cherry-picked.

Dependencies remain subject to their own package licenses.
