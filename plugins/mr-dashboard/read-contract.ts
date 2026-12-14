import {
  internal_DO_NOT_USE_mergeRequestDiffTags as mergeRequestDiffTags,
  defineRpcContract,
  type StandardSchemaV1,
  type StandardSchemaV1Issue,
} from "@pult/plugin-sdk";
import type { EnvironmentMergeRequest } from "./contract.js";

export const MR_DASHBOARD_PLUGIN_ID = "pult--mr-dashboard";
export const ENVIRONMENT_MERGE_REQUESTS_MAX_KEYS = 200;
export const MERGE_REQUESTS_TAG = mergeRequestDiffTags.mergeRequests;
export const SETTINGS_TAG = mergeRequestDiffTags.settings;
export const MERGE_REQUESTS_CHANGED_CHANNEL = "merge-requests-changed";
export const SETTINGS_CHANGED_CHANNEL = "settings-changed";

export function mergeRequestTag(key: string): string {
  return mergeRequestDiffTags.mergeRequest(key);
}

export function threadMergeRequestsTag(threadId: string): string {
  return mergeRequestDiffTags.thread(threadId);
}

export function watchTag(key: string): string {
  return `watch:${key}`;
}

export function viewedTag(key: string): string {
  return mergeRequestDiffTags.viewed(key);
}

export function guideTag(key: string): string {
  return `guide:${key}`;
}

export function environmentMergeRequestTag(environmentId: string): string {
  return `environment:${environmentId}`;
}

export const MR_DASHBOARD_PANEL_PATH = "mr-dashboard";

export interface EnvironmentMergeRequestsReadInput {
  keys: string[];
}

const VENDOR = MR_DASHBOARD_PLUGIN_ID;

function issue(message: string): {
  issues: readonly StandardSchemaV1Issue[];
} {
  return { issues: [{ message }] };
}

const environmentMergeRequestsReadInput: StandardSchemaV1<EnvironmentMergeRequestsReadInput> =
  {
    "~standard": {
      version: 1,
      vendor: VENDOR,
      validate(value) {
        if (typeof value !== "object" || value === null)
          return issue("expected an object");
        const keys: unknown = Reflect.get(value, "keys");
        if (
          !Array.isArray(keys) ||
          keys.length === 0 ||
          keys.length > ENVIRONMENT_MERGE_REQUESTS_MAX_KEYS ||
          !keys.every((key) => typeof key === "string" && key.length > 0)
        )
          return issue(
            `keys must be 1-${ENVIRONMENT_MERGE_REQUESTS_MAX_KEYS} non-empty strings`,
          );
        return { value: { keys } };
      },
    },
  };

const environmentMergeRequestsReadOutput: StandardSchemaV1<
  Record<string, EnvironmentMergeRequest>
> = {
  "~standard": {
    version: 1,
    vendor: VENDOR,
    validate(value) {
      if (typeof value !== "object" || value === null || Array.isArray(value))
        return issue("expected a record of environment rows");
      const rows: Record<string, EnvironmentMergeRequest> = {};
      for (const [key, row] of Object.entries(value)) {
        const outcome: unknown =
          typeof row === "object" && row !== null
            ? Reflect.get(row, "outcome")
            : undefined;
        if (outcome !== "available" && outcome !== "absent")
          return issue(`row ${key} has no known outcome`);
        rows[key] = row as EnvironmentMergeRequest;
      }
      return { value: rows };
    },
  },
};

export const environmentMergeRequestsReadContract = defineRpcContract({
  environmentMergeRequests: {
    experimental_description:
      "The merge request for each environment's current branch in its application, keyed by environment id.",
    input: environmentMergeRequestsReadInput,
    output: environmentMergeRequestsReadOutput,
    keyTags: (key) => [
      environmentMergeRequestTag(key),
      MERGE_REQUESTS_TAG,
      SETTINGS_TAG,
    ],
  },
});
