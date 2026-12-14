import {
  publicApiRoutes,
  typedRoutes,
  type PublicApiSchema,
} from "@pult/server-contract";
import type { Hono } from "hono";
import { ApiError } from "../errors.js";
import {
  readFeatureCatalog,
  setFeatureExplored,
} from "../services/system/feature-catalog.js";
import type { PluginService } from "../services/plugins/plugin-service.js";
import type { AppDeps } from "../types.js";

export function registerFeatureRoutes(
  app: Hono,
  deps: AppDeps,
  plugins: Pick<PluginService, "listFeatures">,
): void {
  const { get, put } = typedRoutes<PublicApiSchema>(app, {
    onValidationError: (message) =>
      new ApiError(400, "invalid_request", message),
  });
  const routes = publicApiRoutes.system;

  get(routes.features, (context) =>
    context.json(readFeatureCatalog(deps, plugins.listFeatures())),
  );

  put(routes.setFeatureExplored, (context, payload) => {
    const result = setFeatureExplored(deps, plugins.listFeatures(), payload);
    if (result.outcome === "unknown_feature") {
      throw new ApiError(
        404,
        "feature_not_found",
        `Unknown feature '${payload.id}'. Run pult guide features to list feature ids.`,
      );
    }
    return context.json(result.catalog);
  });
}
