import { useTranslate, useThreadListLanguage } from "../language.js";
import { createContext, useContext, type ReactNode } from "react";
import type { SidebarSectionId } from "../model/sidebar-section-id.js";
import { Icon } from "@/components/ui/icon";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { ListViewMenu } from "@/components/ui/list-view-menu";
import {
  SidebarControlButton,
  SidebarRowControls,
} from "../rows/SidebarRowControls.js";
import { ThreadListVisibilityMenuItems } from "./ThreadListVisibility.js";
import { SIDEBAR_VIEW_PAGES } from "./SidebarViewItems.js";
import { useThreadSelectionStore } from "../selection/threadSelection.js";

export interface HeaderCreationActions {
  onNewSection?: (anchorSectionId?: SidebarSectionId) => void;
  isCreatingSection?: boolean;
}

const HeaderCreationContext = createContext<HeaderCreationActions>({});
export const SidebarHeaderActionsProvider = HeaderCreationContext.Provider;

export function SidebarHeaderControls({
  label,
  sectionId,
  onNewThread,
  showNewThread = true,
  children,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  label: string;
  sectionId?: SidebarSectionId;
  onNewThread?: () => void;
  showNewThread?: boolean;
  children?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const language = useThreadListLanguage();
  const t = useTranslate();
  const creation = useContext(HeaderCreationContext);
  const selection = useThreadSelectionStore();
  return (
    <SidebarRowControls
      primaryAction={
        showNewThread ? (
          <SidebarControlButton
            label={t("New thread in {section}").replace(
              "{section}",
              () => label,
            )}
            icon="MessageSquarePlus"
            onClick={() => onNewThread?.()}
            disabled={!onNewThread}
          />
        ) : null
      }
    >
      <ListViewMenu
        language={language}
        label={label}
        pages={SIDEBAR_VIEW_PAGES.map((page) => ({
          ...page,
          label: t(page.label),
        }))}
        open={open}
        onOpenChange={onOpenChange}
        onCloseAutoFocus={onCloseAutoFocus}
        triggerProps={{ "data-sidebar-rename-anchor": "" }}
        leading={
          <>
            <DropdownMenuItem
              disabled={!creation.onNewSection || creation.isCreatingSection}
              onSelect={() => creation.onNewSection?.(sectionId)}
            >
              <Icon name="SectionAdd" />
              {t("New section")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => selection.startSelecting()}>
              <Icon name="CircleCheck" />
              {t("Select threads")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        }
        trailing={
          children ? (
            <>
              <DropdownMenuSeparator />
              {children}
            </>
          ) : (
            <ThreadListVisibilityMenuItems />
          )
        }
      />
    </SidebarRowControls>
  );
}

export function SidebarSectionMenuItems({
  onRename,
  onRemove,
}: {
  onRename?: () => void;
  onRemove?: () => void;
}) {
  const t = useTranslate();
  return (
    <>
      {onRename && (
        <DropdownMenuItem onSelect={onRename}>
          <Icon name="Edit" />
          {t("Rename")}
        </DropdownMenuItem>
      )}
      <ThreadListVisibilityMenuItems />
      {onRemove && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onRemove}>
            <Icon name="Trash2" />
            {t("Remove")}
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}
