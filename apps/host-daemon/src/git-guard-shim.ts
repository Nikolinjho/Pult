import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export const GIT_GUARD_DIRECTORY_NAME = "git-guard";

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function renderGitGuardShim(guardDirectory: string): string {
  return `#!/bin/sh
guard_dir=${shellQuote(guardDirectory)}
real_git=""
saved_ifs=$IFS
IFS=:
for dir in $PATH; do
  if [ -z "$dir" ] || [ "$dir" = "$guard_dir" ]; then
    continue
  fi
  if [ -f "$dir/git" ] && [ -x "$dir/git" ]; then
    real_git="$dir/git"
    break
  fi
done
IFS=$saved_ifs
if [ -z "$real_git" ]; then
  echo "git: command not found" >&2
  exit 127
fi
if [ -n "$PULT_GIT_GUARD_ACTIVE" ] || [ -z "$PULT_THREAD_ID" ] || [ -z "$PULT_CLI" ]; then
  exec "$real_git" "$@"
fi
for arg in "$@"; do
  case "$arg" in
    commit|merge|push)
      PULT_REAL_GIT="$real_git" exec "$PULT_CLI" git-guard -- "$@"
      ;;
  esac
done
exec "$real_git" "$@"
`;
}

export async function installGitGuardShim(args: {
  dataDir: string;
  platform?: NodeJS.Platform;
}): Promise<string | null> {
  if ((args.platform ?? process.platform) === "win32") return null;
  const guardDirectory = path.join(args.dataDir, GIT_GUARD_DIRECTORY_NAME);
  const shimPath = path.join(guardDirectory, "git");
  const content = renderGitGuardShim(guardDirectory);
  await mkdir(guardDirectory, { recursive: true });
  const existing = await readFile(shimPath, "utf8").catch(() => null);
  if (existing !== content) {
    const temporaryPath = `${shimPath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, content, { mode: 0o755 });
    await rename(temporaryPath, shimPath);
  }
  await chmod(shimPath, 0o755);
  return guardDirectory;
}
