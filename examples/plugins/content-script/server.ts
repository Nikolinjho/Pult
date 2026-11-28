import type { BbPluginApi } from "@pult/plugin-sdk";

export default function contentScriptExample(pult: BbPluginApi) {
  pult.log.info("Content script example loaded");
}
