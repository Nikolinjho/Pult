---
kind: instruction
title: Pult Guide — Projects
summary: Command reference for project CRUD, attachments, and sources.
intent: Provide complete project command documentation for agents.
editingNotes: Keep flags accurate against the CLI implementation.
---
Project commands

A project maps to a code repository. All threads belong to a project.

  pult project list                         List ordinary projects
    --include-personal                    Also include the personal project
  pult project discover                     Find recently used git repos
    --machine <id-or-name>                Machine to scan (default: local)
    --host <id-or-name>                   Alias for --machine
  pult project history <id>                 List prompt history
  pult project reorder <id>                 Reorder in the sidebar
    --after <id>                          Previous project, or omit for start
    --before <id>                         Next project, or omit for end
  pult project create --name "..." [options]
    --root <path>                         Project source path
    --machine <id-or-name>                Bind the path to a connected machine
    --host <id-or-name>                   Alias for --machine

  An explicit machine/host selector accepts an exact ID or unambiguous name and
  binds --root to that machine. Omitting the selector preserves the existing
  local CLI machine fallback (normally the server machine).

  pult project show <id>                    Show project details
    Accepts proj_personal to inspect Personal.
  pult project update <id>                  Update a project
    --name <name>                         New name

  pult project delete <id>                  Delete project and all threads
    --yes                                 Skip confirmation

Git settings and the default branch:

  pult project settings <id>                Show the project's git settings
  pult project settings set <id> <key> <value>
                                          Change one git setting
  pult project pull <id>                    Fetch origin and fast-forward the
                                          default branch in every checkout
    --status                              Print the last result only

  Settings (defaults in brackets):
    defaultBranchCommits [ask]            What happens when an agent runs git
                                          commit, merge or push against the
                                          default branch: ask (card in the
                                          thread), branch (always create a
                                          branch first) or allow.
    branchNamePattern [<type>/<slug>]     Name for that branch. <type> is the
                                          Conventional Commits type of the
                                          message (chore otherwise), <slug>
                                          its description.
    keepDefaultBranchFresh [true]         Fetch and fast-forward the default
                                          branch in the background.
    defaultBranchRefreshInterval [15m]    15m, 1h or before_worktree. Pult also
                                          refreshes right before a new worktree.

  The default branch is origin/HEAD, falling back to main or master. A pull
  never touches a checkout whose default branch has local commits, has
  diverged from origin, or is checked out with uncommitted changes or an
  unfinished merge; the result reports why. A checkout on another branch only
  has its default-branch ref moved, never its files.

  The commit guard runs for agent shells on macOS and Linux: Pult puts a git
  wrapper first on the agent's PATH. Commands on feature branches, help,
  --dry-run and git run by absolute path pass through untouched.
  The guard follows the repository git runs in (the working directory or -C),
  not the thread's project: it applies the settings of the project whose
  checkout or worktree is that repository, and asks for a repository no
  project uses. When Pult is unreachable git runs as requested; any other
  guard error runs nothing.

Global prompt history:

  pult prompt-history list [--cursor <cursor>] [--limit <number>]

  Lists accepted prompts across projects and threads newest first. Pass the
  returned cursor to continue from the next page.

  Prompt history omits prompts larger than 256 KiB.

Discovery:

  pult project branches <id> --host <id>   List branches for a machine source
  pult project paths <id>                   Search workspace paths
  pult project files <id>                   List workspace files
  pult project content <id> <path>          Read file content (binary is base64;
                                          --json reports contentEncoding)
  pult project commands <id> --provider <id>
                                          List commands and skills
    --machine <id-or-name>                Target project source machine
    --host <id-or-name>                   Alias for --machine
    --environment <id>                    Target environment workspace

  The machine/host and environment selectors are mutually exclusive. An
  environment selects its owning machine and workspace; otherwise an explicit
  machine selects that machine's project source. Omitting both intentionally
  falls back to the server machine's project source.

  Personal file access (`paths`, `files`, `content`) requires an explicit
  --environment <id> belonging to Personal. Personal has no default project
  source; the selected environment must be ready.

  Path and file searches honor Git ignore rules, including local and global
  exclusions; tracked and non-ignored untracked files, including hidden files,
  remain searchable. Non-Git workspaces use filesystem listings. Use
  `pult file list|paths` for listings that include ignored files.

Attachments:

  pult project attachment upload <id>       Upload bytes from the CLI machine
    --client-file <path>                  Path read on this CLI machine
    --filename <name>                     Attachment filename override
    --mime-type <type>                    MIME override (otherwise inferred)
    --upload-id <id>                      Retry ID (1–128 letters, digits, _ or -)

  For the same project, ID, filename, MIME type and bytes, a retry returns the
  original path. The SDK option is projects.attachments.upload({ uploadId, ... }).
  The HTTP header is X-Pult-Upload-Id.

  pult project attachment download <id> <attachment-path>
    --client-file <path>                  Destination on this CLI machine

  Uploads use multipart bytes and return a server-managed attachment DTO. Pass
  its relative `path` to thread --file/--image input. Thread --file and --image
  upload absolute paths and file: URLs from the CLI machine automatically;
  relative values remain existing server attachment paths.
  Uploads are limited to 35MB per file.
  image/heic and image/heif uploads are rejected because no renderer or
  provider can decode them; convert them to JPEG or PNG first. There is no
  command to list or remove project attachments.

Sources:

  Projects can have multiple machine-local path sources.

  pult project source add <projectId>       Add a source
    --path <path>                         Local path
    --clone                               Clone the project's Git remote
    --remote-url <url>                    Git remote override for --clone
    --target-path <path>                  Destination override for --clone
    --machine <id-or-name>                Target machine (--host is an alias)
    --default                             Set as default source

  Explicit project source selectors must name a connected machine. Omitting
  the selector preserves the same local CLI machine fallback as project create.

  pult project source update <projectId> <sourceId>
    --path <path>
    --default

  pult project source delete <projectId> <sourceId>

  A live project must retain at least one source; a project pending deletion
  may remove its last source.
