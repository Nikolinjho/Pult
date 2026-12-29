# Codebase Guidelines

## Task Completion

- Carry the requested change through implementation, relevant verification, and fixes for failures it causes. Continue authorized, reversible local work without asking for approval at each step; ask when a missing user decision blocks progress.
- When the user requests changes to Pult, follow these steps unless the user specifies otherwise.
  1. For each change that affects users, add a Russian release note under `## Unreleased` in `CHANGELOG.md`.
  2. After the checks pass, commit only the changes for this task.
  3. Push the commits to `main` on `origin` without a force push.
  4. Check that the remote `main` branch contains each commit.
- Match verification to the change. Once relevant checks pass, broaden or repeat them only for new changes, failures, or unresolved concerns.
- For every Pult bug fix or feature, show a rendered mockup of the changed behavior in the design proposal. Show the final mockup before you mark the work complete. If the change affects interaction, make the mockup interactive.
- Read the linked guidance when its topic applies to the task.

## Interface References

Pult keeps a catalog of interface libraries in [docs/ui-references.md](docs/ui-references.md). The examples include interfaces for AI products. They show how other products solve the tasks that Pult has. Use the examples as a source of ideas. Pult does not install these libraries as dependencies.

Apply this section to each feature and each change that users can see. This includes small changes and delegated work. It does not include internal changes without a visible effect.

1. Before you design, read the catalog in full. The catalog links the example pages and describes a useful result for each task.
2. Choose the libraries that match the task.
   - Permission requests, thread handoff, and agent timelines: affectUI.
   - Onboarding, release history, and comparison of two images: HorizonX.
   - Voice recording and waiting states: Libraries.dev.
   - Context usage, image comparison, and copy actions: Bencho.
   - Lists, filters, notifications, limits, and tables: BoardUI.
   - Attachments, message navigation, and mobile screens: beUI.
   - Transitions between states: Transitions.dev.
   - Command search, shortcuts, and keyboard navigation: Arc UI.
   - Agent questions, tool call timing, and sounds: Kobra.
   - Charts and diagnostics: Evil Charts.
   - Sliders, tabs, and confirmation gestures: Liquid Glass UI.
3. Open the matching example pages. Do not describe an example from memory or from its name.
4. Compare each example with the current behavior of Pult. Compare the visible elements, the actions, and the result of each action. Then compare the empty, loading, error, and disabled states. Include keyboard use and narrow screens.
5. Choose only the parts that help the user complete the task. Build them with the components and design tokens of Pult. Before you copy code, check the license of that component.
6. Show the chosen parts in the mockup.
7. In the final report, list each example that you opened. For each example, state what you used, what you rejected, and why.
8. If no example matches, or a page does not open, state this in the final report.
9. When you delegate the work, copy this section into the assignment and name the matching libraries. If the delegated report has no list of examples, return the work.

## Code And Contracts

- Code comments are forbidden, except for semantic tool directives and Plugin SDK declaration comments.
- Use neutral, invented names in tests, fixtures, examples, docs, and commit messages. Never copy names of real projects, repositories, companies, products, people, or local paths from your context (global instructions, skills, memory tools, or data in the running app) into the repository.
- When renaming a domain concept, search project-wide for stale names in variables, files, query keys, constants, tests, and docs; TypeScript only catches type references.
- Parse and validate data at system boundaries, then pass typed values internally. Restrict `unknown` and `as X` casts to genuinely unknowable boundaries and narrow immediately.
- Keep one-off types local; share types only for real cross-package contracts.
- Optional or nullable fields must represent meaningful absence. Fill defaults once at the server boundary and pass explicit values through internal routes, commands, and persisted events.
- Delete accepted-but-ignored route or command fields, or implement them end to end. Document route and command behavior when it is non-obvious.

## Server And Daemon

- The server owns product policy: defaults, instructions, manager behavior, tool lists, and thread behavior. The host daemon owns host-local primitives, provider translation, runtime/session management, and workspace execution.
- Return raw host-local data from the daemon; assemble product behavior on the server. Move responsibility across this boundary only when the change requires it.
- Increment `HOST_DAEMON_PROTOCOL_VERSION` for changes to server/daemon wire fields, including their types, requiredness, defaults, or meaning, unless compatibility with the previously shipped daemon is deliberately preserved and tested. This covers session payloads, WebSocket messages, and host RPC commands/results. Shared TypeScript builds do not verify compatibility with enrolled machines; the version bump triggers their update.

## CLI And Plugin API

- Every end-user feature must also be usable through the SDK and `pult` CLI; ship and document these surfaces with the UI.
- For changes to CLI commands/flags or user-facing configuration (env vars, `.pult/` workspace files, settings), update the discoverable surfaces listed in [docs/cli-guide-and-skill.md](docs/cli-guide-and-skill.md).
- New public plugin API members (`@pult/plugin-sdk/app` exports, `app.slots.*` methods, or `PultPluginApi` properties) require an `experimental_` prefix and an entry in [docs/api_to_audit.md](docs/api_to_audit.md) describing behavior, stabilization criteria, and the core callers that use the same path. Stabilization includes the audit, a project-wide rename, and removal of the entry.
- Plumbing only Pult's bundled plugins may call, and that is not meant to become public API, uses an `internal_DO_NOT_USE_` prefix instead of `experimental_`, with an entry in [docs/api_to_audit.md](docs/api_to_audit.md) that names its only callers.
- A plugin API that performs a core action must be the path core uses for that action. Extract core's implementation and route core's controls, shortcuts, and the API through it; never add a parallel plugin-only path. When several surfaces host the action, they share that implementation and one contract test table run against every surface. If core cannot use the API, it is not ready to ship.
- The Plugin Guide is the only plugin API documentation. Add new surfaces to `plugins/plugin-api-docs/src/surfaces.ts` with their SDK symbols.

## Data Access

- Use targeted `WHERE`/`JOIN` queries instead of loading all rows and filtering in JavaScript. Add indexes only when required by the query.
- Change Drizzle schemas and regenerate migrations/snapshots; never edit snapshot JSON manually.
- Never mock the database in tests. Use `createMigratedConnection()` from `@pult/db/testing`, a real SQLite database copied from a template built once by the real migrations. Call `migrate(db)` directly only when testing migrations or an on-disk database.

## UI

- Include English and Russian translations in the same change for every new or changed user-facing string in the app and plugins, including accessibility labels, tooltips, empty states, errors, and plural forms. Use the existing language preference and check both languages before finishing.
- In Russian strings, write product, agent, and Git terms in English, exactly as the English string does. Examples are skill, harness, provider, prompt, subagent, reasoning, context window, compaction, workspace, worktree, checkout, environment, sandbox, workflow, pull request, merge request, and pipeline. Do not add Russian endings to these words. Keep the established Russian words `тред`, `агент`, `плагин`, `модель`, `ветка`, `коммит`, `репозиторий`, `терминал`, `токен`, and `переменные окружения`.
- Follow Pult's existing visual and interaction patterns when adding or changing features. Reuse its components, layout conventions, and design tokens. Before any UI change, read [docs/ui-guidelines.md](docs/ui-guidelines.md) and verify the states it lists in the running app.
- For UI changes, mockups, and reviews, apply the [border rules](docs/ui-guidelines.md#borders). Check for nested borders in the rendered view.
- Use sanctioned typography tokens instead of arbitrary `text-[Npx]` classes.
- Derive theme colors from `--canvas`/`--ink` or other derived tokens; never use achromatic `oklch(L 0 0)` literals. Mix opaque steps in `oklch` and translucent steps in `oklab`. See `apps/app/src/components/ui/theme.css` and `theme.test.ts`.
- Never make a scroll container a container-query container (`@container` or `container-type` with `overflow-*-auto`/`scroll`); Blink then lays out the whole scrolled subtree on every content change. Put the container on the scroller's content child. `scroll-container-queries.test.ts` enforces this.
- Never use CSS `@scope`; it causes severe WebKit style-recalculation costs. Confine styles with zero-specificity `:where(<roots>)` descendant and compound selector arms, as implemented in `packages/plugin-build/src/scope-plugin-utilities.ts`.
- Use the shared persistent responsive drawer for compact slide-out menus, pickers, popovers, and dialogs. Avoid modal primitives that add `inert` or `aria-hidden` to the app root. Start the transform before heavy content; realize content after two animation frames with a timeout fallback, then retain it. Verify representative drawers in iOS Simulator Safari and test app-root and deferred-realization behavior.

## Releases

GitHub builds and publishes a release candidate after each quiet period on `main`. See [docs/pult.md](docs/pult.md#автоматический-выпуск-rc).

- Push finished features to `main`. Do not create a release candidate by hand.
- Publish a stable release only when the owner asks for it. Build it from the commit of the tested release candidate.
- Build an urgent fix from the tag of the last stable release.
- If the `Release Candidate` workflow reports a new test failure, fix the cause. Add a test to `scripts/known-test-failures.json` only if it also fails on the last stable tag.

## Build And Test

- Wait for all active threads before you restart Pult. Use `--ignore-active-threads` only if the owner explicitly requests this override.
- For a local macOS build, follow the [installation procedure](docs/pult.md#переустановка-на-mac).
  1. Run `node scripts/reinstall-pult.mjs --background` from the repository root. Append the bundle path for a custom build. Do not open Terminal.
  2. Check the command output. If the command fails, report the error.
  3. If the installer reports active threads, end your turn. The installer waits for all threads to finish before it restarts Pult.
- Use Turbo for builds, typechecks, and tests so upstream dependencies run first: `pnpm exec turbo run <task> --filter=@pult/<pkg>`. Use the package's actual name for other scopes. Bypass orchestration only for deliberate investigation; do not invoke package scripts or raw `tsc` routinely.
- Generated modules are gitignored: `packages/templates/src/generated/`, `packages/plugin-build/src/generated/`, `packages/plugin-sdk/bundled-types/`, and the pult-plugin-authoring skill's `references/*-api-index.md` (the SDK export lists, from `packages/plugin-sdk/scripts/api-index.mjs`). Never commit them or add a `--check` mode. New generated modules need Turbo tasks with explicit inputs, outputs, and consumer dependencies.
- If a plugin cannot resolve `@pult/plugin-sdk`, run `pnpm exec turbo run build:types --filter=@pult/plugin-sdk`.
- Test plausible failure modes; avoid trivial getters/setters and framework wiring. Pipe slow test output to a file and inspect it.
- On macOS, run each command that starts Electron outside the agent sandbox from the first attempt. In the sandbox, Electron stops with `SIGTRAP`, and macOS shows a crash dialog. This rule includes one-off scripts, the smoke scripts, and the `@pult/desktop` tests. Before you start Electron in a new script or test, call `assertElectronCanLaunch()` from `apps/desktop/scripts/electron-launch-guard.mjs`.
- Build Vitest projects with `sharedWorkerProjects` from `vitest.shared.ts`. Node tests share workers (`isolate: false`); DOM tests and files/helpers that mutate worker-global state receive isolated workers. Restore any global state a test changes.

## Issues, Pull Requests, And Debugging

- When filing issues, follow [docs/filing-issues.md](docs/filing-issues.md): reproduce first, check for duplicates, and include versions, copy-pasteable steps, verbatim expected/actual output, commit-permalink evidence, and what you ruled out. Add evidence to an existing issue when applicable.
- Use [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md): root cause, change, verification that demonstrates the fix, and `Fixes #N` when applicable.
- End every agent-created issue and PR body with `> AGENT GENERATED`.
- Ground debugging in observed state: logs, database queries, server APIs, or CLI output. For dev ports, data directories, entity IDs, and the local QA launcher, see [docs/debugging-and-qa.md](docs/debugging-and-qa.md).
- The optional cloud relay gate (`apps/connect`) runs as a Cloudflare Worker only when you deploy it yourself. Never attach `wrangler tail` or the dashboard's live logs to a production relay: attaching or detaching a tail resets its Durable Objects and drops every connected tunnel. Query stored Workers Logs or the GraphQL Analytics API instead, and reproduce against a separate staging deployment.
