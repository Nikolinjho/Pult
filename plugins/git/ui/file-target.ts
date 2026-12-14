import type { ExperimentalLiveFileTarget } from "@pult/plugin-sdk/app";
import { joinHostPath } from "@pult/domain";
import { parseThreadRepositoryId } from "../thread-repository-id.js";
import type { ThreadRepository } from "../contract.js";

const repositoryHosts = new Map<string, string>();

export function rememberRepositoryHosts(
  repositories: readonly ThreadRepository[],
): void {
  for (const repository of repositories) {
    repositoryHosts.set(repository.id, repository.hostId);
  }
}

export function gitFileTarget(
  environmentId: string,
  path: string,
  ref?: string,
): ExperimentalLiveFileTarget {
  const repository = parseThreadRepositoryId(environmentId);
  const hostId = repositoryHosts.get(environmentId);
  if (repository !== null && hostId !== undefined) {
    const absolute = joinHostPath({
      rootPath: repository.path,
      relativePath: path,
    });
    if (absolute !== null) return { kind: "host", hostId, path: absolute };
  }
  return {
    kind: "workspace",
    environmentId,
    path,
    ...(ref === undefined ? {} : { experimental_ref: ref }),
  };
}
