import { ComposerLanguage } from "./src/language";
import {
  definePluginApp,
  experimental_useComposerRenderer as useComposerRenderer,
} from "@pult/plugin-sdk/app";
import { PromptBoxInternal } from "./src/PromptBoxInternal";
import "./src/composer.css";

function Composer() {
  const { input } = useComposerRenderer();
  return (
    <ComposerLanguage>
      <PromptBoxInternal {...input} />
    </ComposerLanguage>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_composer({
    id: "composer",
    title: "Composer",
    description:
      "Pult's composer: rich text, @-mentions, slash commands, voice and attachments.",
    component: Composer,
  });
});
