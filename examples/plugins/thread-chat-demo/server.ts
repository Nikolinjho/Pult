import type { BbPluginApi } from "@pult/plugin-sdk";

export default function plugin(pult: BbPluginApi) {
  pult.log.info("thread-chat-demo loaded (frontend-only demo)");
}
