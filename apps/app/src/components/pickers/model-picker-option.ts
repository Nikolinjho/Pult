import type { ReasoningLevel } from "@pult/domain";
import type { PickerOption } from "./OptionPicker";

export interface ModelPickerOption extends PickerOption<string> {
  routeProviderId?: string;
  resolveReasoning?: (
    current: ReasoningLevel,
  ) => PickerOption<ReasoningLevel> | undefined;
}
