import type { PultPluginApi } from "@pult/plugin-sdk";

export default function contentScriptExample(pult: PultPluginApi) {
  pult.log.info("Content script example loaded");
}
