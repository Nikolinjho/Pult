import type { BbPluginApi } from "@pult/plugin-sdk";
import { piProviderDeclaration } from "./src/declaration.js";

export default function plugin(pult: BbPluginApi): void {
  const registered = pult.providers.register(piProviderDeclaration());
  pult.onDispose(() => {
    registered.dispose();
  });
}
