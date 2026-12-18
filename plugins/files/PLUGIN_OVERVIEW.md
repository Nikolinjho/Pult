# Files

Open **Files** in the thread side panel to browse workspace folders, filter paths and open a file with the configured file viewer. Refresh to see newly created files. Uses the thread's machine and workspace, including non-Git folders. The tree lists up to 10,000 entries and respects ignore rules.

Use `pult tree list <environment-id> --json` or `sdk.files.listPaths` with the machine and path from `sdk.environments.get`.
