import type { PultPluginApi } from "@pult/plugin-sdk";

export default function plugin(pult: PultPluginApi) {
  pult.log.info("thread-chat-demo loaded (frontend-only demo)");
}
