declare const __PULT_PLUGIN_ID__: string | undefined;

export function usePortalScopeProps(): {
  "data-pult-portaled-overlay": "";
  "data-pult-plugin-root"?: "";
  "data-pult-plugin"?: string;
} {
  const pluginId =
    typeof __PULT_PLUGIN_ID__ === "string" ? __PULT_PLUGIN_ID__ : undefined;
  return {
    "data-pult-portaled-overlay": "",
    "data-pult-plugin-root": "",
    ...(pluginId !== undefined ? { "data-pult-plugin": pluginId } : {}),
  };
}
