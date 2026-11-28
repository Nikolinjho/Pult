import type { FeatureFlags } from "@pult/domain";
import {
  readEnvVarWithDefault,
  resolveEnvLoader,
  type EnvLoaderArgs,
} from "./env.js";
import {
  PULT_FF_PLACEHOLDER_ENV,
  PULT_FF_TIMELINE_WINDOW_EVENT_BUDGET_ENV,
  PULT_FF_INITIATOR_TELEMETRY_ENV,
  DEFAULT_PULT_FF_PLACEHOLDER,
  DEFAULT_PULT_FF_TIMELINE_WINDOW_EVENT_BUDGET,
  DEFAULT_PULT_FF_INITIATOR_TELEMETRY,
} from "./env-vars.js";

type LoadFeatureFlagsArgs = EnvLoaderArgs;

export function loadFeatureFlags(
  args: LoadFeatureFlagsArgs = {},
): FeatureFlags {
  const loader = resolveEnvLoader(args);
  return {
    placeholder: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_FF_PLACEHOLDER,
      definition: PULT_FF_PLACEHOLDER_ENV,
      env: loader.env,
    }),
    initiatorTelemetry: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_FF_INITIATOR_TELEMETRY,
      definition: PULT_FF_INITIATOR_TELEMETRY_ENV,
      env: loader.env,
    }),
    timelineWindowEventBudget: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_FF_TIMELINE_WINDOW_EVENT_BUDGET,
      definition: PULT_FF_TIMELINE_WINDOW_EVENT_BUDGET_ENV,
      env: loader.env,
    }),
  };
}
