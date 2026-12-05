import type { PultPluginApi } from "@acme/plugin-sdk";

export default function plugin(bb: PultPluginApi) {
  bb.log.info("0.4.8 scaffold upgrade fixture loaded");
}
