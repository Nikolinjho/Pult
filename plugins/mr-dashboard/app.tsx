import { definePluginApp } from "@pult/plugin-sdk/app";
import {
  MrDashboardHeader,
  MrDashboardPanel,
  useMrDashboardBadge,
} from "./ui/panel/MrDashboardPanel";
import { ApplicationsSection } from "./ui/settings/ApplicationsSection";
import { SECTION_COPY } from "./ui/settings/copy";
import { DisplaySection } from "./ui/settings/DisplaySection";
import { SourcesSection } from "./ui/settings/SourcesSection";

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "mr-dashboard",
    title: "MR dashboard",
    icon: "GitMerge",
    path: "mr-dashboard",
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
});
