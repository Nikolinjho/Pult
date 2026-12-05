import {
  definePluginApp,
  experimental_THREAD_INFO_ROW_GROUPS,
} from "@pult/plugin-sdk/app";
import { MR_DASHBOARD_PANEL_PATH } from "./read-contract";
import {
  MrDashboardHeader,
  MrDashboardPanel,
  useMrDashboardBadge,
} from "./ui/panel/MrDashboardPanel";
import {
  MergeRequestSegmentAction,
  MergeRequestSegmentSummary,
  useMergeRequestSegmentVisible,
} from "./ui/row/MergeRequestContextSegment";
import { MergeRequestInfoRow } from "./ui/row/MergeRequestInfoRow";
import {
  MergeRequestRowMetadata,
  useMergeRequestRows,
} from "./ui/row/MergeRequestRowMetadata";
import { ApplicationsSection } from "./ui/settings/ApplicationsSection";
import { SECTION_COPY } from "./ui/settings/copy";
import { DisplaySection } from "./ui/settings/DisplaySection";
import { SourcesSection } from "./ui/settings/SourcesSection";

const CONTEXT_SEGMENT_GROUP = "2_pullRequest";

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "mr-dashboard",
    title: "MR dashboard",
    icon: "GitMerge",
    path: MR_DASHBOARD_PANEL_PATH,
    component: MrDashboardPanel,
    headerContent: MrDashboardHeader,
    experimental_useBadge: useMrDashboardBadge,
  });
  app.slots.settingsSection({
    ...SECTION_COPY.sources,
    component: SourcesSection,
  });
  app.slots.settingsSection({
    ...SECTION_COPY.applications,
    component: ApplicationsSection,
  });
  app.slots.settingsSection({
    ...SECTION_COPY.display,
    component: DisplaySection,
  });
  app.slots.experimental_threadContextSegment({
    id: "merge-request",
    title: "Merge request",
    group: CONTEXT_SEGMENT_GROUP,
    order: 20,
    summary: MergeRequestSegmentSummary,
    action: MergeRequestSegmentAction,
    useVisible: useMergeRequestSegmentVisible,
  });
  app.slots.experimental_threadInfoRow({
    id: "merge-request",
    group: experimental_THREAD_INFO_ROW_GROUPS.pullRequest,
    order: 20,
    component: MergeRequestInfoRow,
  });
  app.slots.experimental_threadRowMetadata({
    id: "merge-request",
    useData: useMergeRequestRows,
    component: MergeRequestRowMetadata,
  });
});
