import type { InternalDoNotUseThreadMergeRequest as ThreadMergeRequest } from "@pult/plugin-sdk";
import { experimental_useUiPreference as useUiPreference } from "@pult/plugin-sdk/app";
import { Button } from "@pult/shared-ui/button";
import { COARSE_POINTER_TEXT_SM_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";

export function MergeRequestLink({
  mergeRequest,
  onOpen,
}: {
  mergeRequest: ThreadMergeRequest;
  onOpen: (url: string) => boolean;
}) {
  const ru = useUiPreference("appearance.language") === "ru";
  const { iid, reference, title, webUrl } = mergeRequest;
  if (!/^https?:\/\//i.test(webUrl) || !URL.canParse(webUrl)) return null;
  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className={cn(
        "shrink-0 gap-1.5 px-2 text-muted-foreground max-md:pointer-coarse:h-10",
        COARSE_POINTER_TEXT_SM_CLASS,
      )}
    >
      <a
        href={webUrl}
        target="_blank"
        rel="noopener noreferrer"
        title={`${reference} ${title}`}
        aria-label={
          ru ? `Открыть MR !${iid} в GitLab` : `Open MR !${iid} in GitLab`
        }
        onClick={(event) => {
          if (event.defaultPrevented || event.button !== 0) return;
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
            return;
          if (onOpen(webUrl)) event.preventDefault();
        }}
      >
        MR !{iid}
        <Icon name="ExternalLink" aria-hidden />
      </a>
    </Button>
  );
}
