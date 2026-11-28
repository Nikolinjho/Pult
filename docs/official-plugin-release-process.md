# Releasing Pult Official plugins

Official plugins ship **bundled inside the Pult app**. There is no separate
publish pipeline: app packaging builds each plugin through its Turbo-cached
`prepare:bundled` task and copies the collection into
`<server dist>/builtin-plugins/<name>`. Plugins → Browse plugins installs
official plugins from that local bundled copy; no network is involved.

Every bundled plugin lives in `plugins/<name>`. The directory does not record
the install policy. `autoInstall` in the registry does: `BUILTIN_PLUGINS`
entries reconcile automatically, and `OFFICIAL_PLUGINS` entries stay store-only
until a user installs them.

The official plugins are:

| Directory                    | Package name                   | Store entry          | Plugin id            |
| ---------------------------- | ------------------------------ | -------------------- | -------------------- |
| `plugins/browser-automation` | `pult-plugin-browser-automation` | `browser-automation` | `browser-automation` |
| `plugins/github`             | `pult-plugin-github`             | `github`             | `github`             |
| `plugins/docs`               | `pult-plugin-simple-notes`       | `docs`               | `simple-notes`       |
| `plugins/memory`             | `pult-plugin-memory`             | `memory`             | `memory`             |
| `plugins/tailscale`          | `pult-plugin-pult--tailscale`      | `tailscale`          | `pult--tailscale`      |
| `plugins/tasks`              | `pult-plugin-tasks`              | `tasks`              | `tasks`              |

## Releasing a change

1. Land the plugin change on `main` like any other code change. Bump the
   plugin's `package.json` version when the change is user-visible — the
   version is shown in plugin management and drives startup reconciliation
   (an installed official plugin re-points to the new bundled copy when its
   version or root directory changes).
2. Ship a normal Pult app release. The packaging step builds changed plugins and reuses cached
   outputs for unchanged plugins; installed plugins pick up the new code at
   the next server start.

Never check in `plugins/*/dist` or `plugins/*/.bundled-runtime`; they are generated.

## Adding a new official plugin

1. Create the plugin under `plugins/<name>` with a `pult` manifest
   block (`server`, optional `app`, `branding`, optional `skills`). Name the
   package `pult-plugin-pult--<name>` so its plugin id is `pult--<name>`. Pult refuses
   non-bundled installs of `pult--` ids and the marketplace rejects them, so a
   new bundled plugin cannot collide with a community plugin. The ids bundled
   before this rule are frozen in
   `apps/server/test/services/plugins/builtin-registry.test.ts`.
2. Add an entry to `OFFICIAL_PLUGINS` in
   `apps/server/src/services/plugins/builtin-registry.ts` with the store
   `name`, the derived `pluginId`, `defaultEnabled`, and a `category` for the
   Browse tab. The registry-invariant test
   (`apps/server/test/services/plugins/official-plugins.test.ts`) verifies the
   declared plugin id matches the manifest.

3. Add `@pult/plugin-build` as a `workspace:*` dev dependency and
   `"prepare:bundled": "pult-plugin-build prepare-bundled"` to the plugin's scripts.
   Add the plugin's package as a workspace dependency of `@pult/bundled-plugins`.
   Keep task configuration in the root `turbo.json`.

## Verify locally

```bash
pnpm exec turbo run build --filter=pult-app
ls packages/pult-app/server/dist/builtin-plugins
```

Every bundled plugin directory must contain a rewritten `package.json`
pointing at `./dist/server.js` plus the prebuilt `dist/` artifacts. Then, in a
dev build:

```bash
pult plugin search docs
pult plugin install docs --yes
pult plugin list
pult plugin remove simple-notes
```
