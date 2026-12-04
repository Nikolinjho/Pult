import { Fragment, useState, type ReactNode } from "react";
import {
  getHostPathDirname,
  getRelativeHostPath,
  isHostPathWithin,
  joinHostPath,
} from "@pult/domain";
import { Icon } from "@pult/shared-ui/icon";
import { InfoListRow } from "@pult/shared-ui/info-list-row";
import { useHostDirectory } from "@/hooks/queries/host-queries";
import { ThreadFilesContentContext } from "./thread-info-registration";
import { useThreadWorkspaceFolders } from "@/hooks/queries/thread-panel-queries";
import { InfoListMoreRow, InfoSection } from "./info/info-list";
import { resolveRightPanelFileIconName } from "./rightPanelFileVisuals";

const DIRECTORY_PAGE_SIZE = 100;

interface DirectoryProps {
  hostId: string;
  canonicalRoot?: string;
  root: string;
  selectedPath: string | null;
  path: string;
  depth: number;
  expanded: ReadonlySet<string>;
  toggle: (path: string) => void;
  openFile: (path: string) => void;
}

function Directory(props: DirectoryProps) {
  const { hostId, root, path, depth, expanded, toggle, openFile } = props;
  const [limit, setLimit] = useState(DIRECTORY_PAGE_SIZE);
  const listing = useHostDirectory(hostId, path, true);
  if (listing.isError) {
    return (
      <li>
        <button type="button" onClick={() => void listing.refetch()}>
          Couldn’t load folder. Retry
        </button>
      </li>
    );
  }
  if (!listing.data || listing.isPlaceholderData)
    return <li role="status">Loading folder…</li>;
  const directoryPath = listing.data.directory;
  const canonicalRoot = props.canonicalRoot ?? directoryPath;
  if (
    !isHostPathWithin({ rootPath: canonicalRoot, candidatePath: directoryPath })
  )
    return (
      <li className="text-muted-foreground">
        Folder is outside this workspace
      </li>
    );
  if (listing.data.entries.length === 0)
    return <li className="text-muted-foreground">Empty folder</li>;
  const entries = listing.data.entries;
  const selectedRelative =
    props.selectedPath &&
    getRelativeHostPath({ rootPath: path, candidatePath: props.selectedPath });
  const selectedChild = selectedRelative?.split("/")[0];
  const visibleEntries = entries.slice(0, limit);
  const selectedIndex = selectedChild
    ? entries.findIndex((entry) => entry.name === selectedChild)
    : -1;
  if (selectedIndex >= limit) visibleEntries.push(entries[selectedIndex]!);
  const remaining = entries.length - visibleEntries.length;
  return (
    <>
      {visibleEntries.map((entry) => {
        const childPath = joinHostPath({
          rootPath: path,
          relativePath: entry.name,
        });
        if (!childPath) return null;
        const relative = getRelativeHostPath({
          rootPath: root,
          candidatePath: childPath,
        });
        if (!relative) return null;
        const directory = entry.kind === "directory";
        const isOpen = directory && expanded.has(childPath);
        return (
          <Fragment key={entry.path}>
            <InfoListRow
              depth={depth}
              leading={
                <Icon
                  name={
                    directory
                      ? isOpen
                        ? "ChevronDown"
                        : "ChevronRight"
                      : resolveRightPanelFileIconName(relative)
                  }
                  className="size-3 text-muted-foreground"
                  aria-hidden
                />
              }
              name={entry.name}
              title={relative}
              selected={!directory && childPath === props.selectedPath}
              expanded={directory ? isOpen : undefined}
              target={{
                kind: "button",
                onSelect: () =>
                  directory ? toggle(childPath) : openFile(childPath),
              }}
            />
            {isOpen ? (
              <Directory
                {...props}
                path={childPath}
                canonicalRoot={canonicalRoot}
                depth={depth + 1}
              />
            ) : null}
          </Fragment>
        );
      })}
      {remaining > 0 ? (
        <InfoListMoreRow
          depth={depth}
          expanded={false}
          label={`Show ${Math.min(DIRECTORY_PAGE_SIZE, remaining)} more`}
          onToggle={() => setLimit(limit + DIRECTORY_PAGE_SIZE)}
        />
      ) : null}
    </>
  );
}

export interface AttachedFilesProps {
  threadId: string;
  environmentId: string | null;
  openFile: (path: string, hostId: string) => void;
}

function AttachedFolders({
  threadId,
  environmentId,
  ...tree
}: AttachedFilesProps &
  Pick<DirectoryProps, "selectedPath" | "expanded" | "toggle">) {
  const folders = useThreadWorkspaceFolders(threadId, environmentId, true);
  if (!folders.data?.length) return null;
  return (
    <InfoSection label="Project folders">
      <ul aria-label="Project folders">
        {folders.data.map((folder) => {
          const isOpen = tree.expanded.has(folder.path);
          return (
            <Fragment key={folder.id}>
              <InfoListRow
                depth={0}
                leading={
                  <Icon
                    name={isOpen ? "ChevronDown" : "ChevronRight"}
                    className="size-3 text-muted-foreground"
                    aria-hidden
                  />
                }
                name={folder.kind === "worktree" ? folder.path : folder.name}
                title={folder.path}
                expanded={isOpen}
                target={{
                  kind: "button",
                  onSelect: () => tree.toggle(folder.path),
                }}
              />
              {isOpen ? (
                <Directory
                  {...tree}
                  openFile={(path) => tree.openFile(path, folder.hostId)}
                  hostId={folder.hostId}
                  root={folder.path}
                  path={folder.path}
                  depth={1}
                />
              ) : null}
            </Fragment>
          );
        })}
      </ul>
    </InfoSection>
  );
}

export function ThreadFilesTreeProvider({
  hostId,
  root,
  openFile,
  selectedPath = null,
  storage,
  attached,
  selectedHostPath,
  children,
}: {
  hostId?: string;
  root?: string | null;
  selectedPath?: string | null;
  openFile?: (relativePath: string) => void;
  storage?: ReactNode;
  attached?: AttachedFilesProps;
  selectedHostPath?: string | null;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [lastFile, setLastFile] = useState<string | null>(null);
  const selected =
    root && selectedPath
      ? joinHostPath({ rootPath: root, relativePath: selectedPath })
      : selectedHostPath;
  if (selected && selected !== lastFile) {
    setLastFile(selected);
    const next = new Set(expanded);
    let ancestor = getHostPathDirname(selected);
    while (ancestor) {
      next.add(ancestor);
      const parent = getHostPathDirname(ancestor);
      if (parent === ancestor) break;
      ancestor = parent;
    }
    setExpanded(next);
  }
  const toggle = (path: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  return (
    <ThreadFilesContentContext.Provider
      value={
        <div className="space-y-4 p-3 text-sm">
          <InfoSection label="Workspace">
            {hostId && root && openFile ? (
              <ul aria-label="Workspace files">
                <Directory
                  hostId={hostId}
                  root={root}
                  selectedPath={lastFile}
                  path={root}
                  depth={0}
                  expanded={expanded}
                  toggle={toggle}
                  openFile={(path) => {
                    const relative = getRelativeHostPath({
                      rootPath: root,
                      candidatePath: path,
                    });
                    if (relative) openFile(relative);
                  }}
                />
              </ul>
            ) : (
              <p className="text-muted-foreground">Workspace unavailable</p>
            )}
          </InfoSection>
          {attached ? (
            <AttachedFolders
              {...attached}
              expanded={expanded}
              toggle={toggle}
              selectedPath={lastFile}
            />
          ) : null}
          {storage}
        </div>
      }
    >
      {children}
    </ThreadFilesContentContext.Provider>
  );
}
