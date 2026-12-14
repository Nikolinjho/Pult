import {
  definePluginApp,
  type ComposerDraftReplacement,
  type ComposerDraftSnapshot,
} from "@pult/plugin-sdk/app";
import { FeaturesPanel } from "./features/FeaturesPanel";
import { FeaturesSidebar } from "./features/FeaturesSidebar";
import {
  FEATURES_PANEL_ID,
  FEATURES_PANEL_PATH,
  FEATURES_PANEL_TITLE,
} from "./features/model";
import { FeatureWatcher, useFeaturesBadge } from "./features/watchers";

const CREATE_PLUGIN_PROMPT = "Create a new Pult plugin that ";

export function withCreatePluginPrompt(
  draft: ComposerDraftSnapshot,
): ComposerDraftReplacement {
  const leadingCommand = draft.mentions.find(
    (mention) => mention.kind === "command" && mention.from === 0,
  );
  const rest = draft.text.slice(leadingCommand?.to ?? 0).trimStart();
  const body = rest.startsWith(CREATE_PLUGIN_PROMPT)
    ? rest.slice(CREATE_PLUGIN_PROMPT.length)
    : rest;
  const removed = draft.text.length - body.length;
  const shift = CREATE_PLUGIN_PROMPT.length - removed;
  return {
    text: `${CREATE_PLUGIN_PROMPT}${body}`,
    mentions: draft.mentions
      .filter((mention) => mention.from >= removed)
      .map((mention) => ({
        ...mention,
        from: mention.from + shift,
        to: mention.to + shift,
      })),
  };
}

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
  app.composer.customize({
    id: "create-plugin",
    plusMenu: [
      {
        id: "plugin",
        label: "Plugin",
        icon: "Plug02",
        run: ({ composer }) => composer.replace(withCreatePluginPrompt),
      },
    ],
  });
});
