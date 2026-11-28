import { constants } from "node:fs";
import { isPathWithinDirectory } from "@pult/process-utils";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  HostDaemonOnlineRpcResult,
  WorkspaceProjectSkillFile,
} from "@pult/host-daemon-contract";
import {
  CommandDispatchError,
  type CommandOf,
} from "../command-dispatch-support.js";
import { SKILL_FILE_NAME } from "../command-discovery.js";
import { isFsErrorWithCode } from "../fs-errors.js";
import { readFileForTransport } from "./file-read.js";
import { listSharedSkills } from "./list-skills.js";
import { findSkillFiles, resolveSkillPath } from "@pult/skill-index";
import { provisionWorkspace } from "@pult/host-workspace";
import { WorkspaceError } from "pult-environment-provider-host/workspace-git";
import { resolveWorkspaceEntry } from "../workspace-dir.js";

const PROJECT_SKILLS_ENTRY = "skills";
const AGENT_INSTRUCTIONS_ENTRY = "AGENTS.md";
type SkillReadPolicy =
  CommandOf<"host.read_workspace_agent_context">["projectSkillRead"];

type WorkspaceFolder =
  HostDaemonOnlineRpcResult<"host.read_workspace_agent_context">["folders"][number];

interface ProjectSkillFiles {
  relativePath: string;
  skills: WorkspaceProjectSkillFile[];
  truncated: boolean;
}

function isMissingPathError(error: unknown): boolean {
  return (
    isFsErrorWithCode(error, "ENOENT") ||
    (error instanceof CommandDispatchError && error.code === "ENOENT")
  );
}

async function readContainedUtf8File(args: {
  filePath: string;
  rootPath: string;
}): Promise<string | null> {
  try {
    const file = await readFileForTransport({
      followRootSymlink: false,
      resolvedPath: args.filePath,
      resultPath: args.filePath,
      rootPath: args.rootPath,
    });
    if (!("content" in file)) {
      return null;
    }
    return file.contentEncoding === "utf8"
      ? file.content
      : Buffer.from(file.content, "base64").toString("utf8");
  } catch (error) {
    if (isMissingPathError(error)) {
      return null;
    }
    throw error;
  }
}

async function readProjectSkillFile(args: {
  directoryName: string;
  rootPath: string;
  skillsRootPath: string;
  maxFileBytes: number;
  remainingBytes: number;
}): Promise<WorkspaceProjectSkillFile | null> {
  const directoryPath = path.join(args.skillsRootPath, args.directoryName);
  try {
    const filePath = path.join(directoryPath, SKILL_FILE_NAME);
    const realPath = await resolveSkillPath(filePath, args.rootPath);
    if (realPath === null) return null;
    const stat = await fs.stat(realPath);
    if (!stat.isFile()) return null;
    if (!isPathWithinDirectory(await fs.realpath(args.rootPath), realPath)) {
      throw new CommandDispatchError(
        "invalid_path",
        "Skill file escapes read root",
      );
    }
    const oversized = {
      kind: "oversized" as const,
      directoryName: args.directoryName,
      sizeBytes: stat.size,
    };
    const budgetExceeded = {
      kind: "budget-exceeded" as const,
      directoryName: args.directoryName,
    };
    if (stat.size > args.maxFileBytes) return oversized;
    if (stat.size + 2 > args.remainingBytes) return budgetExceeded;
    const limit = Math.min(args.maxFileBytes, args.remainingBytes);
    const file = await fs.open(
      realPath,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    let content: string;
    try {
      let bytes = Buffer.allocUnsafe(Math.min(stat.size + 1, limit + 1));
      let length = 0;
      while (length <= limit) {
        if (length === bytes.length) {
          const grown = Buffer.allocUnsafe(
            Math.min(bytes.length * 2, limit + 1),
          );
          bytes.copy(grown);
          bytes = grown;
        }
        const result = await file.read(
          bytes,
          length,
          bytes.length - length,
          null,
        );
        if (result.bytesRead === 0) break;
        length += result.bytesRead;
      }
      if (length > args.maxFileBytes)
        return { ...oversized, sizeBytes: length };
      if (length > limit) return budgetExceeded;
      content = bytes.subarray(0, length).toString("utf8");
    } finally {
      await file.close();
    }
    if (Buffer.byteLength(JSON.stringify(content)) > args.remainingBytes)
      return budgetExceeded;
    return { kind: "file", directoryName: args.directoryName, content };
  } catch (error) {
    if (isMissingPathError(error)) return null;
    throw error;
  }
}

async function readProjectSkillFiles(
  rootPath: string,
  policy: SkillReadPolicy,
): Promise<ProjectSkillFiles> {
  const skillsRoot = await resolveWorkspaceEntry(
    rootPath,
    PROJECT_SKILLS_ENTRY,
  );
  const skillsRootPath = skillsRoot.absolutePath;
  if (
    (await fs.realpath(skillsRootPath).catch(() => null)) !== null &&
    (await resolveSkillPath(skillsRootPath, rootPath)) === null
  ) {
    throw new CommandDispatchError(
      "invalid_path",
      "Skills path escapes read root",
    );
  }
  const directoryNames = (
    await findSkillFiles({
      path: skillsRootPath,
      shape: "skill",
      boundaryPath: rootPath,
    })
  )
    .map((file) => file.name)
    .filter(
      (name) => !name.startsWith(".") && !policy.excludeNames.includes(name),
    );
  const skills: WorkspaceProjectSkillFile[] = [];
  let remainingBytes = policy.maxContentBytes;
  for (const directoryName of directoryNames.slice(0, policy.limit)) {
    const file = await readProjectSkillFile({
      directoryName,
      rootPath,
      skillsRootPath,
      maxFileBytes: policy.maxFileBytes,
      remainingBytes,
    });
    if (file === null) continue;
    if (file.kind === "file")
      remainingBytes -= Buffer.byteLength(JSON.stringify(file.content));
    skills.push(file);
  }
  return {
    relativePath: skillsRoot.relativePath,
    skills,
    truncated: directoryNames.length > policy.limit,
  };
}

async function readAgentInstructions(args: {
  include: boolean;
  rootPath: string;
}): Promise<{ content: string | null; relativePath: string }> {
  const file = await resolveWorkspaceEntry(
    args.rootPath,
    AGENT_INSTRUCTIONS_ENTRY,
  );
  if (!args.include) {
    return { content: null, relativePath: file.relativePath };
  }
  const content = await readContainedUtf8File({
    filePath: file.absolutePath,
    rootPath: args.rootPath,
  });
  const trimmed = content?.trim() ?? "";
  return {
    content: trimmed.length > 0 ? trimmed : null,
    relativePath: file.relativePath,
  };
}

async function inspectWorkspaceFolder(
  folderPath: string,
): Promise<WorkspaceFolder> {
  if (!path.isAbsolute(folderPath)) {
    throw new CommandDispatchError(
      "invalid_path",
      "folderPaths entries must be absolute",
    );
  }
  try {
    const folder = await provisionWorkspace({ path: folderPath });
    return { path: folderPath, isGitRepo: folder.isGitRepo };
  } catch (error) {
    if (error instanceof WorkspaceError && error.code === "path_not_found") {
      return { path: folderPath, isGitRepo: false };
    }
    throw error;
  }
}

export async function readWorkspaceAgentContext(
  command: CommandOf<"host.read_workspace_agent_context">,
): Promise<HostDaemonOnlineRpcResult<"host.read_workspace_agent_context">> {
  if (!path.isAbsolute(command.rootPath)) {
    throw new CommandDispatchError("invalid_path", "rootPath must be absolute");
  }
  const [projectSkills, agentInstructions, sharedSkills, folders] =
    await Promise.all([
      readProjectSkillFiles(command.rootPath, command.projectSkillRead),
      readAgentInstructions({
        include: command.includeAgentInstructions,
        rootPath: command.rootPath,
      }),
      listSharedSkills({
        cwd: command.rootPath,
        roots: command.sharedSkillRoots,
      }),
      Promise.all(command.folderPaths.map(inspectWorkspaceFolder)),
    ]);
  return {
    agentInstructions: agentInstructions.content,
    agentInstructionsRelativePath: agentInstructions.relativePath,
    projectSkills: projectSkills.skills,
    projectSkillsRelativePath: projectSkills.relativePath,
    projectSkillsTruncated: projectSkills.truncated,
    sharedSkills,
    folders,
  };
}
