---
kind: instruction
title: Pult Guide — Agent Configuration
summary: User and workspace files that customize agent instructions and skills.
intent: Document the user and workspace files that shape agent behavior for threads.
editingNotes: Keep accurate against the server's agent-instructions reader and skill loader.
---
Agent configuration

Pult reads agent configuration from the app data dir and from a project's .pult/
directory. These files shape how agents behave in provider-backed threads.

Legacy .pult/ directory:

  Repositories set up before the rename may still keep these files in a
  legacy .pult/ directory. For each file or folder below (AGENTS.md, skills/,
  plugins.json, workflows/) Pult reads the .pult/ entry and falls back to the
  legacy .pult/ entry when the .pult/ one is missing. Pult never moves or
  rewrites files in a repository on its own. Run `pult workspace migrate
  [path]` to move the legacy .pult/ directory to .pult/; it refuses when .pult/
  already exists and leaves staging the move in git to you
  (`git add -A .pult .pult`).

User instructions (<dataDir>/AGENTS.md):

  Add an AGENTS.md file to the Pult data dir (usually ~/.local/share/pult/AGENTS.md) to give
  every provider-backed thread across all projects default user-level
  instructions. Pult reads <dataDir>/AGENTS.md and appends its contents to the
  thread system prompt for all providers when a provider session starts.

Workspace instructions (.pult/AGENTS.md):

  Add a .pult/AGENTS.md file to a workspace to give every thread that runs there
  repo-specific instructions. Pult reads <workspace>/.pult/AGENTS.md and appends its
  contents to the thread system prompt for all providers, after any
  <dataDir>/AGENTS.md instructions, when a provider session starts. Track it with
  git so fresh managed worktrees include it.

  Only the plural AGENTS.md is read, only from the exact data-dir and
  workspace-root .pult/ locations above (Pult does not walk parent directories), and
  an empty file is ignored. This is Pult's own provider-agnostic instruction
  injection, separate from provider-native instruction files. Codex reads a
  repo-root AGENTS.md. Claude Code 2.1.277 and later also reads AGENTS.md when
  no project or ancestor CLAUDE.md or CLAUDE.local.md takes precedence. Older
  Claude Code versions and sessions without its built-in AGENTS.md support
  still require CLAUDE.md.

Skills (.pult/skills/):

  A skill is a reusable instruction file that Pult injects into a thread and
  exposes to the agent as a slash command. Place project skills under
  .pult/skills/<name>/SKILL.md in a workspace. Each SKILL.md has YAML frontmatter
  with `name` (lowercase, hyphenated, matching the directory) and `description`,
  followed by the instruction body.

  Pult resolves skills from three sources, in increasing precedence:

    plugin     Skills from enabled plugins, including the bundled Pult guide.
    user       <dataDir>/skills (e.g. ~/.local/share/pult/skills).
    project    <workspace>/.pult/skills.

  A project skill overrides a user or plugin skill with the same name. Two
  skills with the same name within one source collide and are both dropped.

  User skill roots, directories, and SKILL.md entries may be symlinks. Project
  skill and command links must stay within the workspace or repository boundary.
  Supporting files inside injected skill trees must be ordinary files/directories.
  Listings collapse skills that share a name and identical SKILL.md content
  across roots; different content or a different name stays distinct. Existing IDs still address the original
  registration. Linked registrations are read-only. Codex receives a selected
  skill as a structured name/path input, including when steering an active turn.

  Use `pult skill list` to inspect installed and discovered skills and copy the
  opaque skill ID. `pult skill show|files <skill-id>` reads that exact skill;
  `pult skill show <skill-id> --json` returns the revision required by `pult skill
  update <skill-id> --revision <sha256>`. `pult skill delete <skill-id>` and
  update are restricted to editable, user-owned skills. These workspace-scoped
  commands default to `PULT_PROJECT_ID`, then the personal project; pass
  `--project` or `--environment` when a different workspace is required.

  Use `pult skill search [query]` to browse skills.sh (no query lists what is
  trending; `--page` starts at 0 and `--per-page` defaults to 24). JSON
  `installs` counts the `ranking` window; `lifetimeInstalls` may be null. Use `pult skill registry detail
  <registry-skill-id>` to inspect metadata and the bounded file preview, and
  `pult skill install <registry-skill-id>` to install that canonical registry
  identity into Pult user skills. Registry commands are server-wide and do not
  accept workspace selectors.

  Use the skill-creator skill to author and iterate on skills.

Pult guide plugin:

  The enabled-by-default Pult guide plugin owns the Pult introduction and the
  pult-cli, pult-plugin-authoring, and skill-creator skills. Settings → Installed
  plugins → Pult guide exposes introduction, a master skills switch, and one
  switch per skill. All default to true. Use:

    pult plugin config pult-guide set introduction false
    pult plugin config pult-guide set skills false
    pult plugin config pult-guide set pultCli false
    pult plugin config pult-guide set pluginAuthoring false
    pult plugin config pult-guide set skillCreator false
    pult plugin config pult-guide set submitPlugin false

  Changes apply when agent configuration is next assembled. They do not erase
  existing conversation text or disable independently installed copies.
