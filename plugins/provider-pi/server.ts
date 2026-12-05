import type { PultPluginApi } from "@pult/plugin-sdk";
import { piProviderDeclaration } from "./src/declaration.js";

export default function plugin(pult: PultPluginApi): void {
  const registered = pult.providers.register(piProviderDeclaration());
  pult.onDispose(() => {
    registered.dispose();
  });
}
