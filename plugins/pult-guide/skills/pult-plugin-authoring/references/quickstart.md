# Plugin quickstart

## Quickstart

```
pult plugin new hello            # scaffolds ./pult-plugin-hello: a todo list with a sidebar page, `pult hello` CLI, and a skill
cd pult-plugin-hello
pult plugin install .            # registers the directory in place (--yes to skip the prompt)
pult plugin dev                  # rebuild app/host bundles + reload on every save
```

`pult plugin new` needs no running server. It installs the scaffold's npm
dependencies, including `@pult/plugin-sdk` pinned to this Pult's exact SDK
version, and warns when that SDK version is not on npm yet. When npm leaves a
package out, it prints the manual `npm install --include=dev` step to run
before `pult plugin build`.

A plugin installed from `$PULT_THREAD_STORAGE` or from a Pult-managed workspace
(such as a thread's worktree) keeps working after Pult deletes that folder: Pult
first copies it to `<dataDir>/plugins/<id>/preserved-source` and moves the
install there. `pult plugin install` prints a `note:` line when this applies.
Later edits belong in that copy.

## Manifest

The manifest is `package.json`. This block is illustrative. The scaffold adds
the current engine values and the entries for its generated surfaces.

```json
{
  "name": "pult-plugin-hello",
  "version": "0.1.0",
  "type": "module",
  "pult": {
    "name": "Hello",
    "description": "A friendly example plugin.",
    "branding": { "icon": "Zap" },
    "server": "./server.ts",
    "app": "./app.tsx",
    "skills": ["skills"]
  }
}
```

- `pult.server` (required) — backend entry; see backend-foundation.md.
- `pult.app` (optional) — frontend entry; see frontend-registration.md.
- `pult.host` (optional, singular) — full-trust Node 22 ESM entry that the
  daemon runs on hosts. The server entry calls it through typed host RPC, and
  provider bridges ship in it; see "pult.hosts" in backend-foundation.md.
- `pult.skills` (optional) — relocates the auto-imported skills directories
  (default `skills/`; `[]` opts out). Every `skills/<name>/SKILL.md` is
  injected into agent threads as the plugin skills tier.
- `pult.themes` (optional) — contributes palettes to Settings → Appearance and
  `pult theme list`. Each entry is
  `{ id, name, description?, css: "./themes/name.css", codeTheme? }`;
  `codeTheme` is `{ dark?, light? }` where each side is a bundled Shiki /
  Pierre name or a plugin-relative VS Code theme `.json` file. Pult namespaces
  its selectable id as `plugin:<plugin-id>:<id>`. Only loaded plugins
  contribute.
- `pult.experimental_features` (optional) — what the plugin adds, listed in
  What's in Pult and `pult guide features`. Each entry is `{ id, section,
title, description, where, cli?, show?, exploredOn?, since }`: `section`
  is one of Threads, Composer, Code review, Git, Environments, Agents,
  Access, Appearance; `where` says where to find it; `cli` is a `pult …`
  command; `show` is a quick palette action id that "Show me" runs (see
  `experimental_usePaletteAction`); `exploredOn` (`panel:<pluginId>/<path>`,
  `settings:<section>` or `tab:<pluginId>/<tabId>`) marks it explored when
  that place opens; `since` is the `YYYY-MM-DD` it shipped, which decides New.
  Ids are unique within the plugin and appear as `<pluginId>/<id>`. Only
  enabled plugins contribute.
- `pult.name` and `pult.description` (required) — non-empty human-facing plugin
  identity. The top-level package `name` remains the package identity and
  source of the plugin id. distribution.md covers how the store uses
  `pult.description`. To label a plugin's status, end `pult.name` (or a
  marketplace `displayName`) with one short bracketed tag, such as
  `Account Pooler [Experimental]` or `Memory [Early access]`. Plugin
  cards and details show the bracketed text as a tag beside the name: gray by
  default, and colored for reserved tags (`[Experimental]`). Write the tag in
  sentence case (`[Early access]`, not `[Early Access]`), keep it to 24
  characters or fewer, and use brackets, not parentheses; longer or other
  suffixes stay part of the name. Older Pult versions show the full name as text.
- `pult.branding` (required) — declare `pult.branding.icon` as either the plugin's
  canonical Pult icon name, such as `Zap`, or a plugin-relative compact SVG path
  such as `./assets/icon.svg`. A namespaced `"<pluginId>/<name>"` glyph is
  refused here; the plugin's own mark points at its file directly. Pult
  validates path-shaped SVGs (well-formed XML with an `<svg>` root, no
  doctype or processing instruction), hash-serves them, then renders them as
  CSS masks so their shape inherits the surrounding text color; SVG colors
  are ignored. Named inline icons use `currentColor`; compact SVG assets
  should contain only the intended transparent glyph shape.
  Pult reuses this icon on roomy surfaces when no logo override is declared.
  Add `logo.light` only for intentionally different rich/full-size identity
  artwork; optional `logo.dark` is preferred in dark mode. Pult uses a declared
  logo where space permits, such as roomy Settings rows and cards. Logo paths
  are explicit plugin-relative `.svg`, `.png`, or `.webp` files: nulls, empty
  strings, missing/escaping files, unsupported extensions, and a dark logo
  without a light logo fail the manifest. `pult plugin build` refuses an SVG
  logo that carries a script vector (a `script`, `handler` or `listener`
  element, an `on*` attribute, or a `javascript:` href). Every SVG Pult serves
  carries `nosniff` and a `default-src 'none'` CSP. There is
  no root logo auto-detection. Logo-only manifests remain supported, so at
  least an icon or light logo is required. Do not duplicate the same artwork
  across `icon` and `logo`.
  Compact sidebar, menu, action, mention, and panel-title surfaces prefer the
  plugin-owned icon asset, then a named manifest icon, then a contribution's
  local `icon` hint, then Zap. Branding changes are picked up on
  `pult plugin reload`.
- `pult.branding.experimental_icons` (optional) — the plugin's own icon
  vocabulary for timeline rows, tool presentations, and provider marks: a map
  of declared name → plugin-relative SVG, such as
  `{ "receipt": "./icons/receipt.svg" }`. Names start with a lowercase letter
  or digit and then use lowercase letters, digits, or `-` (≤ 48 characters,
  ≤ 64 entries); each file is a `.svg` inside the plugin directory, at most
  32 KiB, and must pass a reject-only validator: no doctype or processing
  instruction; no `script`, `handler`, `listener`, `iframe`, `foreignObject`,
  `image`, `video`, `audio`, `a` or `style` element; no element outside the
  SVG namespace; no `on*` attribute; no `href`/`xlink:href` that is not a
  same-document `#` reference; no backslash (CSS escape) in any attribute
  value; no `url()`, `src()`, `image()` or `image-set()` in any attribute
  value unless it targets a same-document `#` reference; no SMIL
  `attributeName` naming an `on*` handler or an `href`; no `xml:base`. Any
  violation fails the plugin load with a message naming the icon.
  Reference an entry by its namespaced glyph `"<pluginId>/<name>"` anywhere a
  Pult icon name is accepted; another plugin's id or an undeclared name is
  refused. Pult serves each file hashed from
  `/api/v1/plugins/<id>/assets/icons/<name>.svg`, lists them on the
  installed-plugin inventory as `icons`, and draws them as `currentColor`
  masks (web) or tinted SVG views (mobile), so ship monochrome shapes. How a
  persisted row's glyph is checked and what it falls back to is the
  presentation contract in `docs/provider-plugin-api.md` §3.
- `engines.pult` — optional compatibility range checked at load and during
  update selection against the Pult app version. Dev builds (Pult `0.0.0`) skip
  enforcing it and annotate that on check results.
- `engines.pultPluginSdk` — optional SDK compatibility range. The scaffold uses
  the repository SDK version. Absent means a legacy manifest. Managed
  (`git:`/`npm:`) installs refuse a plugin that needs a newer SDK than the
  host provides, or one pinned to a different major; path installs surface it
  as `incompatible` at load. Updates select only candidates that satisfy both
  ranges (see distribution.md).

## Plugin id

Default to `pult-plugin-hello` for the package name. Scoped names such as
`@acme/pult-plugin-hello` are also supported. The plugin id is the final
package-name component minus the `pult-plugin-` prefix. Pult lowercases it,
replaces non-alphanumeric runs with `-`, and trims separators. An empty result
is invalid. Every bundled plugin id is reserved for its bundled source, and
ids starting with `pult--` are reserved for plugins bundled with Pult. The ids
`npm`, `cache`, `runtime`, and `snapshots` are refused because Pult keeps its own
folders under those names in `<dataDir>/plugins/`. The id namespaces routes,
storage, settings, and CLI commands.

## Builds, installs, and dependencies

- Path installs load `pult.server` as TypeScript directly. `pult plugin build`
  also emits `dist/server.js` + `server.js.map` + `server.meta.json`; the
  server bundle externalizes the SDK and `better-sqlite3` (use
  `pult.storage.database()` for plugin-owned SQLite). Builtin, official, git,
  and npm installs whose `dist/server.js` was built for the running SDK major
  load that bundle instead of the TypeScript source.
- `pult plugin build` compiles `pult.app` into minified `dist/app.js`, `app.css`,
  and `app.meta.json` (`pult plugin dev` keeps them readable) and bundles
  `pult.host` into `dist/host.js`, its source map, and `host.meta.json`. Path
  and git installs build automatically at install time, and a build failure
  fails the install. A committed `dist/` is always replaced by the bundles Pult
  builds. Path installs build from dependencies you have already installed.
- Git installs use Pult's bundled npm (neither npm nor Node needs to be on
  `PATH`; `git` does) to run
  `npm install --omit=dev --omit=optional --ignore-scripts` (lifecycle scripts
  never run), keep node_modules (bundling cannot inline data files read at
  runtime), then build declared app, server, and host source and validate its
  metadata. An npm plugin must publish `dist/app.js` + `dist/app.meta.json`
  when it declares `pult.app`, and its host bundle and metadata when it declares
  `pult.host`.
- `pult plugin build` stamps every declared artifact's `dist/*.meta.json` with
  `sdkMajor`, `sdkVersion`, `artifactFormatVersion` (currently `1`),
  `pluginId`, `pluginVersion`, and `builtWith: { pultVersion, pluginSdkVersion }`.
  Managed installs reject artifacts whose `pluginId`/`pluginVersion` disagree
  with the package manifest, or whose SDK major does not match the host.
  `app.meta.json` also lists `runtimeSlots`, the shimmed host modules the
  bundle imports. Pult downloads `@pierre/diffs` only before evaluating a bundle
  that lists it; a bundle built without the field gets every slot.
- Give every mount and portal your plugin id. Current `lib/portal-scope`
  and the shared overlays set `data-pult-plugin` next to `data-pult-plugin-root`.
  If `app.js` sets `data-pult-plugin-root` without it, as copies of
  `lib/portal-scope` from before July 2026 do, `pult plugin build` warns, and Pult
  serves that plugin the slower stylesheet, whose utilities also match any
  id-less root. Refresh it with
  `npx shadcn add @pult/portal-scope`.
- Runtime imports that Pult does not shim belong in `dependencies`; validator
  imports such as Zod are ordinary runtime dependencies that the build
  bundles. `devDependencies` is for types and tooling only. A build-required
  package left there makes the plugin uninstallable from git, and unbuildable
  after any install that omits dev deps — including the packaged CLI's own,
  which runs npm under `NODE_ENV=production`. Every package Pult shims at
  runtime (listed in frontend-hooks-and-ui.md) is the opposite: the build
  never bundles it, but `tsc` still resolves its declarations, so each one you
  import needs a type-only `devDependencies` entry at the host's version
  (`pult plugin new` writes all of them; `pult plugin types` repins them). Never
  put one in `dependencies` — that bundles a second copy beside the host's.
  Host entries have one exception for the SDK itself; see backend-foundation.md.
- Building yourself (CI, or verifying a build without a running Pult): add
  `pult-app` to `devDependencies` and set `"build": "pult plugin build"`.
  `pult plugin build` needs no running server, but the manifest still needs
  `pult.server`; only `pult plugin dev` needs a running Pult, because it reloads the
  installed plugin. Depending on `pult-app@X` builds against exactly that
  release's shim configuration. Pult downloads a pinned esbuild and Tailwind
  toolchain on a machine's first git or path build (never for a prebuilt npm
  install), so cache `<dataDir>/plugins/toolchain-*` in CI.

Backend API imports normally stay type-only. The root runtime exports are
`defineRpcContract`, `experimental_defineHostEntry`, the numeric
`PLUGIN_CLI_OUTPUT_MAX_BYTES` ceiling, and the CLI helpers `defineCli`,
`cliCommand`, and `PluginCliError`:
`import { defineRpcContract, type PultPluginApi } from "@pult/plugin-sdk"`.
The scaffold tsconfig typechecks both `server.ts` and `app.tsx`.

## On-disk state

Each plugin has `<dataDir>/plugins/<id>/data.db` (its SQLite), `secrets/`
(secret settings + HTTP token), `files/` (the plugin's own files, from
`pult.storage.experimental_directory()`), and `logs/plugin.log` (JSONL, rotated
at 5MB). Uninstall deletes `secrets/` and `files/`; `data.db` and logs stay.
