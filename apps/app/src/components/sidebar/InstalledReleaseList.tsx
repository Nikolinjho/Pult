import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Nodes } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { SystemVersionResponse } from "@pult/server-contract";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import {
  TreeItem,
  TreeView,
  treeLevelTextClass,
} from "@pult/shared-ui/tree-view";
import { cn } from "@pult/shared-ui/lib/utils";
import { useLanguage, useTranslate } from "@/lib/i18n";
import { sdk } from "@/lib/sdk";

type Release = NonNullable<
  SystemVersionResponse["changes"]
>["releases"][number];

const markdown = unified().use(remarkParse);
const russianPlural = new Intl.PluralRules("ru");

function changeCount(count: number, language: string) {
  if (language === "ru") {
    const form = russianPlural.select(count);
    return `${count} ${form === "one" ? "изменение" : form === "few" ? "изменения" : "изменений"}`;
  }
  return `${count} ${count === 1 ? "change" : "changes"}`;
}

function plainText(node: Nodes): string {
  if (
    node.type === "text" ||
    node.type === "inlineCode" ||
    node.type === "code"
  )
    return node.value;
  if (node.type === "break") return "\n";
  if (node.type === "image") return node.alt ?? "";
  if (!("children" in node)) return "";
  return node.children
    .map(plainText)
    .join(node.type === "listItem" || node.type === "list" ? "\n" : "");
}

function releaseChanges(body: string) {
  const changes: { heading: string; text: string }[] = [];
  let heading = "";
  for (const block of markdown.parse(body).children) {
    if (block.type === "heading") {
      heading = plainText(block).trim();
      continue;
    }
    for (const item of block.type === "list" ? block.children : [block]) {
      const text = plainText(item).trim();
      if (text) changes.push({ heading, text });
    }
  }
  return changes;
}

function ReleaseRow({
  release,
  latest,
}: {
  release: Release;
  latest: boolean;
}) {
  const t = useTranslate();
  const language = useLanguage();
  const [expanded, setExpanded] = useState(latest);
  const changes = useMemo(() => releaseChanges(release.body), [release.body]);
  const { version, title } = release;
  const empty = t("No release notes published.");
  const count = changes.length ? changeCount(changes.length, language) : "";
  return (
    <TreeItem
      id={version}
      level={1}
      label={[version, title, count].filter(Boolean).join(" ")}
      expanded={expanded}
      onExpandedChange={setExpanded}
      className="min-h-9 py-2"
      group={
        changes.length === 0 ? (
          <TreeItem
            id={`${version}-empty`}
            level={2}
            label={empty}
            className="text-sm text-muted-foreground"
          >
            {empty}
          </TreeItem>
        ) : (
          expanded &&
          changes.map(({ heading, text }, index) => {
            const added = /^(new|new features|added|новое|добавлено)$/iu.test(
              heading,
            );
            const fixed =
              /^(fixed|fixes|bug fixes|исправлено|исправления)$/iu.test(
                heading,
              );
            const section = added
              ? t("New features")
              : fixed
                ? t("Bug fixes")
                : heading;
            const id = `${version}-${index}`;
            return (
              <TreeItem
                key={id}
                id={id}
                level={2}
                label={`${section} ${text}`.trim()}
                className="items-start py-2"
              >
                {(added || fixed) && (
                  <Icon
                    name={added ? "Plus" : "Check"}
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      added ? "text-success-foreground" : "text-primary",
                    )}
                    aria-hidden
                  />
                )}
                <div
                  className={cn(treeLevelTextClass(2), "min-w-0 wrap-anywhere")}
                >
                  {section && (
                    <div className="font-medium text-foreground">{section}</div>
                  )}
                  <div className="whitespace-pre-wrap text-muted-foreground">
                    {text}
                  </div>
                </div>
              </TreeItem>
            );
          })
        )
      }
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className={treeLevelTextClass(1)}>{version}</span>
        {title && (
          <span className="min-w-0 text-sm wrap-anywhere">{title}</span>
        )}
        {count && (
          <span className="ml-auto text-xs text-muted-foreground">{count}</span>
        )}
      </div>
    </TreeItem>
  );
}

export default function InstalledReleaseList({
  open,
  previousVersion,
  currentVersion,
}: {
  open: boolean;
  previousVersion: string;
  currentVersion: string;
}) {
  const t = useTranslate();
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["installed-release-notes", previousVersion, currentVersion],
    queryFn: async ({ signal }) => {
      const result = await sdk.system.version({ changes: true, signal });
      if (
        result.previousVersion !== previousVersion ||
        result.currentVersion !== currentVersion
      )
        return null;
      return result.changes ?? null;
    },
    enabled: open,
    retry: false,
    networkMode: "always",
    staleTime: (query) => (query.state.data?.complete ? 10 * 60_000 : 0),
  });
  const releases = data?.releases ?? [];
  const failed = isError || !data?.complete;
  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm text-muted-foreground">
      {isFetching ? (
        <p role="status">{t("Loading release notes…")}</p>
      ) : failed ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status">
            {releases.length
              ? t("Some releases could not be loaded.")
              : t("Could not load release notes.")}
          </p>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            {t("Retry")}
          </Button>
        </div>
      ) : (
        releases.length === 0 && (
          <p role="status">{t("No release notes published.")}</p>
        )
      )}
      {releases.length > 0 && (
        <TreeView
          label={t("What's new")}
          className="rounded-lg border p-2 text-foreground"
        >
          {releases.map((release, index) => (
            <ReleaseRow
              key={release.version}
              release={release}
              latest={index === 0}
            />
          ))}
        </TreeView>
      )}
    </div>
  );
}
