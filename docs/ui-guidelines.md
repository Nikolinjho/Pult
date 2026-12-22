# UI guidelines

Read this before adding or changing UI in `apps/app`, `packages/shared-ui`, or a plugin frontend. It lists the shared primitives that already encode Pult's layout, sizing, and states. New UI composes them; it does not re-derive spacing, sizes, or colors by hand.

## Layout and spacing

- Spacing between sibling blocks belongs to their shared container, not to each block. Render a new block inside the container that already spaces its siblings. A block rendered next to that container, rather than inside it, loses the rhythm and touches its neighbors.
- Sidebar sections stack with `SIDEBAR_SECTION_STACK_CLASS` (`plugins/thread-list/app/list/SidebarSectionOrderList.tsx`). A group of sections rendered outside `SidebarSectionOrderList` uses the same class, plus `SIDEBAR_SECTION_STACK_GAP_CLASS` before the next stack. Wrap a new top-level section in `TopLevelSidebarSection`.
- Sticky headers paint the sidebar background over whatever scrolls under them. Content placed directly above a sticky header must keep the stack gap, or the header covers its last row. The sticky offsets and paddings are owned by `[data-sidebar-sticky-stack]` in `apps/app/src/components/ui/theme.css`; do not add separate `top-*` offsets.
- A control bar sits above the column or region it affects and spans only that region. In a list-and-detail layout, the list's filters, segments and `…` view menu form the list column's own toolbar, with the `…` menu at its right end as in the thread list header; the detail pane runs from the top of the panel to the bottom, with its own header aligned to that toolbar row and a full-height resize handle. Never span one control bar across a list and an independent detail pane: it reads as filtering both. When a narrow layout shows the detail in place of the list, the list toolbar goes away with the list. The MR dashboard panel (`plugins/mr-dashboard/ui/panel/MrDashboardPanel.tsx`) is the reference caller.
- Use the Tailwind spacing scale (`gap-1.5`, `space-y-4`, `mt-1`). Never use arbitrary values (`mt-[7px]`) unless an existing primitive in the same area already uses that value.

## Borders

- Group related content with spacing, alignment, and headings first. If necessary, use a subtle background or a single divider between groups.
- Use at most one enclosing border for a group. Inside a bordered panel, keep cards, sections, and rows free of enclosing borders. Count borders from shared components and parent containers, including borders drawn with rings or shadows.
- Keep visible boundaries on controls that need them, such as text fields. Preserve indicators for keyboard focus, selection, and errors.
- Check the complete view with nested sections open. For example, `SettingsSection` uses a heading and spacing. Use `SettingsRowList` for dividers between rows.

## Rows, glyphs, and states

- Sidebar rows take their classes from `packages/shared-ui/src/components/ui/sidebar-row-classes.ts`: base, padding, text, glyph slot, selected, accent, open-in-split, and control states. Do not restyle a row's hover or selected state locally.
- Status glyphs use `SIDEBAR_STATUS_ICON_CLASS` or `SIDEBAR_STATUS_GLYPH_BOX_CLASS`. The unread dot is `SIDEBAR_SUCCESS_STATUS_DOT_CLASS`. Do not add rings, halos, or shadows to indicators.
- Each indicator means one thing. Do not merge one item's state with its children's state into a single glyph; show the aggregate as a separate, quieter element, such as a `text-2xs` muted count.
- Hover-revealed row controls use the `SIDEBAR_HOVER_ACTIONS_*` classes from `sidebar-hover-actions.ts`, so they stay reachable on touch.
- Hover transitions come from `motion.ts`: `LIST_HOVER_TRANSITION` for list rows and `CONTROL_HOVER_TRANSITION` for controls.

## Reuse before you build

Before you design a feature or a change that users can see, read the [UI references](ui-references.md) in full. Follow the selection steps in that document. `AGENTS.md` defines what to report.

- Never invent a parallel control for something Pult already has. Find the existing surface first (thread list, settings, pickers, composer) and reuse its component, or extract it into `packages/shared-ui` and switch the original to the extracted version.
- List views (sorting, grouping, view options) use `ListViewMenu` from `packages/shared-ui/src/components/ui/list-view-menu.tsx`: the `…` trigger, Organize / Sort by / Filter pages as submenus (pages on compact viewports), and `ListViewMenuCheckItem`, `ListViewMenuRadioItem` and `ListViewSortItems` for the check marks and sort direction arrows. The thread list (`plugins/thread-list/app/list/SidebarViewItems.tsx`) and the MR dashboard (`plugins/mr-dashboard/ui/panel/ListToolbar.tsx`) are the reference callers.
- Multi-value filters use `CheckboxFilterPicker` from `packages/shared-ui/src/components/ui/checkbox-filter-picker.tsx`: a compact trigger, a search field, an "All …" row and a checkbox per value, in the shared responsive popover. Single-value pickers with search use the branch picker primitives (`branch-picker-primitives.tsx`).
- Nested and expandable lists use `TreeView` and `TreeItem` from `packages/shared-ui/src/components/ui/tree-view.tsx`: a `ChevronRight` disclosure on the left that rotates when open, one fixed indent step per level, a thin guide line from each parent down its children, `role="tree"` with `aria-level` and `aria-expanded`, and arrow-key navigation. Deeper levels are visually subordinate: `treeLevelTextClass(level)` gives `text-sm font-medium`, then `text-sm`, then `text-xs`. Never style a disclosure parent as a card (background, border, rounded pill) or put its chevron on the right. The MR dashboard pipeline and activity replies (`plugins/mr-dashboard/ui/panel/`) and the editor file tree (`plugins/monaco-editor/components/FileTreePanel.tsx`) are the reference callers.
- Diffs are rendered only with the shared diff view from `packages/shared-ui/src/components/git-diff/files-view/`: `DiffFilesView` for a list of changed files (navigator with folder tree and path filter, virtualized file cards, collapse, Viewed marks, `renderFileHeaderExtras` for per-file badges or actions) and `DiffFileCard` for a single file (with `lineComments` for comment drafts). Feed it `DiffFilesViewEntry` items and loaded patches; `buildFilePatch` completes hunk-only patches such as GitLab's. Never build your own file cards, collapse or Viewed controls around `experimental_Diff`. The thread Diff tab (`plugins/git/ui/diff/DiffFilesPanel.tsx`) and the MR dashboard Changes and Guide views (`plugins/mr-dashboard/ui/panel/ReviewView.tsx`) are the reference callers; both run the contract cases in `files-view-contract.ts`.

## Typography

- The scale is `text-2xs`, `text-xs`, `text-sm`, and `text-base` from `theme.css`. No other size tokens exist (there is no `text-caption`). Never write `text-[Npx]`.
- `text-2xs` (10px) is for chrome only: counts, ids, and dividers. Never pair it with a color dimmer than `subtle-foreground`.
- Coarse-pointer phones rescale the whole scale in `theme.css`. Do not add per-component mobile font sizes. Use `coarse-pointer-sizing.ts` for touch-sized icons, rows, and buttons.
- Emphasis inside a row is `font-medium text-foreground`. Secondary text is `text-muted-foreground`.

## Color

- Use theme tokens only (`foreground`, `muted-foreground`, `subtle-foreground`, `destructive`, `success-foreground`, `sidebar-*`). The theme rules in `AGENTS.md` apply.
- Before introducing a new semantic color, find the closest existing one in the same surface and reuse it.

## Settings

- Build settings pages from `apps/app/src/components/ui/settings-section.tsx`: `SettingsSection`, `SettingsRowList`, `SettingsRow`, `SettingsDetailRow`, and `SettingsWithControl`. Use `ChoiceDropdownSetting` for enumerated choices.
- Every new setting gets a description in the settings search catalog (`setting-descriptions.ts`, `settings-search.ts`, `useSettingsSearchCatalog.ts`).
- Copy is short, English, sentence case.

## Verifying UI changes

Typecheck and unit tests do not catch layout defects. Before calling a UI change done, open it in the running app and check every state that the change can reach:

- selected, hovered, and focused rows;
- scrolled content under sticky headers, with the last row of each section selected;
- collapsed and expanded groups, and empty sections;
- narrow sidebar width and a coarse-pointer viewport;
- light and dark themes.

Compare against a neighboring surface that already looks right, such as a new sidebar section against Threads, and measure their boxes when the spacing looks different.
