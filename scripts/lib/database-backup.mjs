import { constants } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { join } from "node:path";

const BACKUP_PATTERN = /^pult-\d+\.\d+\.\d+(-rc\.\d+)?\.db(?:-wal)?$/;

async function cloneIfPresent(source, target) {
  try {
    await copyFile(source, target, constants.COPYFILE_FICLONE);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function backupDatabase({ dataDir, version }) {
  const name = `pult-${version}.db`;
  const candidate = BACKUP_PATTERN.exec(name)?.[1] !== undefined;
  if (!BACKUP_PATTERN.test(name))
    throw new Error(`Cannot name a database backup for version ${version}.`);
  const directory = join(dataDir, "backups");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const staged = await mkdtemp(join(directory, ".copy-"));
  try {
    const source = join(dataDir, "pult.db");
    if (!(await cloneIfPresent(source, join(staged, name)))) return null;
    await cloneIfPresent(`${source}-wal`, join(staged, `${name}-wal`));
    for (const entry of await readdir(directory)) {
      const match = BACKUP_PATTERN.exec(entry);
      if (match && (match[1] !== undefined) === candidate)
        await rm(join(directory, entry));
    }
    for (const entry of await readdir(staged))
      await rename(join(staged, entry), join(directory, entry));
    return join(directory, name);
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}
