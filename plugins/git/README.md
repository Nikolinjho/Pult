# Git

Owns git status, changed files, diffs and the Diff tab for Pult environments. Bundled and enabled by default.

- `host.ts` runs git in the environment's workspace on its machine: status, diff, changed files, patches and branch options. Reads share one cache per workspace path.
- `server.ts` resolves environments, fills in the merge base the thread uses, serves the keyed `status` and `patches` reads, `files`, `diff`, `fileSide`, `branches`, `fetchRemoteBranches` (called when a branch picker opens) and the Viewed and merge-base mutations, and registers `pult git`. `server/invalidation.ts` turns the daemon's file and ref change events into one coalesced refresh per environment.
- `app.tsx` registers the Diff tab (`experimental_tab`, with a file or commit target and the `toggle-diff` command), the Info rows and sections, and the changed-files segment of the composer's thread context row. Their components live in `ui/`. Diff line comments live in `ui/diff/review/`: drafts are kept per thread in the client's `localStorage`, drawn through `experimental_Diff`'s `experimental_lineComments`, and sent with `useSdk().threads.send` (`queue-if-active`) or `usePultNavigate().toCompose`.
- `contract.ts` is the public contract. Core reads it with `pluginId: "pult--git"` for the Commit dialog, the composer branch chip and `pult thread show`, the way any other plugin would.

Viewed marks live in the plugin's own database (`server/viewed.ts`). Upgrading Pult hands the marks core used to store to the plugin through its KV storage, and the plugin moves them into that database on its next load.
