/**
 * `@pult/plugin-sdk` — the typed facade plugin authors compile against.
 *
 * The root export carries the side-effect-free app and host-contract types
 * plus the backend contract (`PultPluginApi`, the
 * `server.ts` factory argument — types only, implemented by the Pult server).
 * The `./app` subpath adds the runtime bindings that `pult plugin build` shims
 * to the host's shared runtime.
 */
export * from "./app-contract.js";
export * from "./backend-contract.js";
export * from "./cli-spec.js";
export * from "./host-contract.js";
export type * from "./json-value.js";
export * from "./rpc-contract.js";
export { experimental_THREAD_ACTION_GROUPS } from "./thread-action-groups.js";
export {
  experimental_THREAD_CONTEXT_SEGMENT_GROUPS,
  experimental_THREAD_INFO_ROW_GROUPS,
  experimental_THREAD_INFO_SECTION_GROUPS,
} from "./thread-info-groups.js";
export { PultHttpError as experimental_PultHttpError } from "@pult/sdk/http-error";
export type {
  ExperimentalDesktopBrowsersArea,
  ExperimentalDesktopBrowserScope,
  ExperimentalDesktopBrowserLease,
  ExperimentalDesktopBrowserCreateInput,
  ExperimentalDesktopBrowserAcquireInput,
} from "@pult/sdk";

export type * from "./machine-bootstrap.js";

export {
  normalizeHostPath as experimental_normalizeHostPath,
  resolveHostPath as experimental_resolveHostPath,
  isHostPathWithin as experimental_isHostPathWithin,
  joinHostPath as experimental_joinHostPath,
  getHostPathDirname as experimental_getHostPathDirname,
  getHostPathBasename as experimental_getHostPathBasename,
  getRelativeHostPath as experimental_getRelativeHostPath,
  getHostPathComparisonKey as experimental_getHostPathComparisonKey,
} from "@pult/domain";

/**
 * Cuts `value` to at most `maxChars` UTF-16 code units without splitting a
 * surrogate pair, so an emoji at the cut is dropped whole instead of leaving
 * half of it. Experimental: see docs/api_to_audit.md.
 */
export { sliceUtf16Head as experimental_sliceUtf16Head } from "@pult/text-utils";
export {
  internal_DO_NOT_USE_MERGE_REQUEST_DIFF_DISCOVERY_METHOD,
  internal_DO_NOT_USE_MERGE_REQUEST_DIFF_MAX_FILES,
  internal_DO_NOT_USE_mergeRequestDiffContract,
  internal_DO_NOT_USE_mergeRequestDiffFileSchema,
  internal_DO_NOT_USE_mergeRequestDiffSchema,
  internal_DO_NOT_USE_mergeRequestDiffTags,
  internal_DO_NOT_USE_threadMergeRequestSchema,
  type InternalDoNotUseMergeRequestDiff,
  type InternalDoNotUseMergeRequestDiffFile,
  type InternalDoNotUseThreadMergeRequest,
} from "./merge-request-diff-contract.js";
