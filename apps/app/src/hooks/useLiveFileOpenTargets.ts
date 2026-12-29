import { useHostDaemon } from "@/hooks/useHostDaemon";
import { useLocalOpenTargets } from "@/hooks/useLocalOpenTargets";
import {
  getLiveFileOpenContext,
  resolveLiveFilePath,
  useResolvedLiveFileRoot,
  type LiveFileRoot,
} from "@/hooks/useResolvedLiveFileTarget";

export interface LiveFileManager {
  name: string;
  showFile: (path: string) => void;
}

export function useLiveFileOpenTargets(root: LiveFileRoot | null) {
  const resolved = useResolvedLiveFileRoot(root);
  const { isLocalDaemonHost } = useHostDaemon();
  const localTargets = useLocalOpenTargets({
    enabled: resolved.status === "available",
    ...(resolved.status === "available"
      ? {
          openContext: getLiveFileOpenContext({
            hostId: resolved.hostId,
            isLocalDaemonHost,
            serverOrigin: window.location.origin,
          }),
        }
      : {}),
  });
  const { fileOpenTargets, openPathInFileTarget } = localTargets;
  const fileManagerTarget = fileOpenTargets.find(
    (target) => target.kind === "file-manager",
  );
  const fileManager: LiveFileManager | null =
    resolved.status === "available" && fileManagerTarget !== undefined
      ? {
          name: fileManagerTarget.label,
          showFile: (path) => {
            void openPathInFileTarget({
              lineNumber: null,
              path: resolveLiveFilePath(resolved, path),
              rememberTarget: false,
              targetId: fileManagerTarget.id,
            });
          },
        }
      : null;
  return {
    ...localTargets,
    fileManager,
    root: resolved,
    canOpenExternally:
      resolved.status === "available" &&
      localTargets.canOpenPreferredFileTarget,
  };
}
