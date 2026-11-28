import { useContext } from "react";
import { PluginContext } from "@/components/plugin/plugin-context";

type PluginScopeAttribute = `data-pult-plugin-scope-${string}`;

export type PluginRootProps = {
  "data-pult-plugin-root": "";
  "data-pult-plugin": string;
} & { [attribute in PluginScopeAttribute]: "" };

export function pluginScopeAttribute(pluginId: string): PluginScopeAttribute {
  return `data-pult-plugin-scope-${pluginId}`;
}

export function pluginRootProps(pluginId: string): PluginRootProps {
  const props: PluginRootProps = {
    "data-pult-plugin-root": "",
    "data-pult-plugin": pluginId,
  };
  props[pluginScopeAttribute(pluginId)] = "";
  return props;
}

export function usePortalScopeProps():
  | { "data-pult-portaled-overlay": "" }
  | ({ "data-pult-portaled-overlay": "" } & PluginRootProps) {
  const pluginId = useContext(PluginContext);
  return pluginId === null
    ? { "data-pult-portaled-overlay": "" }
    : { "data-pult-portaled-overlay": "", ...pluginRootProps(pluginId) };
}
