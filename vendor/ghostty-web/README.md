# Pult build of ghostty-web

Pult ships the ESM renderer with its Ghostty WASM embedded so the desktop terminal can start offline. The package is based on coder/ghostty-web v0.4.0 and its pinned ghostty-org/ghostty submodule. Both MIT licenses are included in the archive.

The native patch exposes the URI and soft-wrap flag at an absolute buffer position. It also supports runtime theme changes and initializes recycled terminal pages on WASM. The web patch uses this metadata for links, selection and history, and exposes the focus, clipboard and link callbacks used by Pult.

To rebuild, put Zig 0.15.2 and Bun 1.3.2 on PATH, then run `sh vendor/ghostty-web/rebuild.sh` with Git and Python 3 available. The script verifies both source revisions, applies the upstream WASM API patch and the two local patches, and creates the package consumed by pnpm.
