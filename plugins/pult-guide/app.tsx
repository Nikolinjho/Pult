import { definePluginApp } from "@pult/plugin-sdk/app";
import { composerCustomization } from "./composer";
import { FeaturesPanel } from "./features/FeaturesPanel";
import { FeaturesSidebar } from "./features/FeaturesSidebar";
import {
  FEATURES_PANEL_ID,
  FEATURES_PANEL_PATH,
  FEATURES_PANEL_TITLE,
} from "./features/model";
import { FeatureWatcher, useFeaturesBadge } from "./features/watchers";

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: FEATURES_PANEL_ID,
    title: FEATURES_PANEL_TITLE,
    icon: "Explore",
    path: FEATURES_PANEL_PATH,
    component: FeaturesPanel,
    experimental_sidebar: FeaturesSidebar,
    experimental_useBadge: useFeaturesBadge,
  });
  app.slots.experimental_appOverlay({
    id: "feature-watcher",
    component: FeatureWatcher,
  });
  app.composer.customize(composerCustomization);
});
