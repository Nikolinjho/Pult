import type { Host } from "@pult/domain";
import { searchPickerOptions } from "@pult/shared-ui/picker-search";

export const MACHINE_SEARCH_MIN_OPTIONS = 5;

export function searchMachineHosts(
  hosts: readonly Host[],
  query: string,
): readonly Host[] {
  return searchPickerOptions({
    options: hosts,
    query,
    getLabel: (host) => host.name,
    getAliases: (host) => [host.id],
  });
}
