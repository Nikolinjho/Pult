import { operationComplete } from "../services/lib/operation-response.js";
import { browserRequestProblem } from "../browser-request-guard.js";
import type { Hono } from "hono";
import {
  desktopBrowserCreateRequestSchema,
  desktopBrowserAcquireRequestSchema,
  desktopBrowserImportCookiesRequestSchema,
  desktopBrowserInstanceRequestSchema,
  desktopBrowserSignInRequestSchema,
  desktopBrowserUpdateLoginRequestSchema,
  desktopBrowserOpenLoginFormRequestSchema,
  publicApiRoutes,
  typedRoutes,
  type PublicApiSchema,
} from "@pult/server-contract";
import type { AppDeps } from "../types.js";
import { ApiError } from "../errors.js";
import {
  proveDesktopBrowserBroker,
  acquireDesktopBrowserControl,
  captureDesktopBrowserTab,
  createDesktopBrowserTab,
  desktopBrowserTabAction,
  importDesktopBrowserCookies,
  listDesktopBrowserImportSources,
  listDesktopBrowserLogins,
  signInDesktopBrowser,
  updateDesktopBrowserLogin,
  openDesktopBrowserLoginForm,
  listDesktopBrowserInstances,
  listDesktopBrowserTabs,
  openDesktopBrowserConnection,
  releaseDesktopBrowserControl,
} from "../services/desktop-browsers.js";

export function registerDesktopBrowserRoutes(app: Hono, deps: AppDeps) {
  const { post } = typedRoutes<PublicApiSchema>(app, {
    onValidationError: (message) =>
      new ApiError(400, "invalid_request", message),
  });
  const routes = publicApiRoutes.desktopBrowsers;
  for (const route of Object.values(routes)) {
    app.use(route.path, async (context, next) => {
      const problem = browserRequestProblem(context, deps, {
        requireJsonForMutation: true,
      });
      if (problem)
        throw new ApiError(
          problem.status,
          problem.status === 403
            ? "forbidden_origin"
            : "unsupported_media_type",
          problem.error,
        );
      await next();
    });
  }
  post(routes.brokerProof, async (c, input) => {
    c.header("Cache-Control", "no-store");
    return c.json(await proveDesktopBrowserBroker(deps, input));
  });
  post(routes.listInstances, async (c, input) =>
    c.json(await listDesktopBrowserInstances(deps, input.hostId)),
  );
  post(routes.listTabs, async (c, input) =>
    c.json(await listDesktopBrowserTabs(deps, input)),
  );
  post(routes.createTab, async (c, input) =>
    c.json(
      await createDesktopBrowserTab(
        deps,
        desktopBrowserCreateRequestSchema.parse(input),
      ),
    ),
  );
  post(routes.acquireControl, async (c, input) =>
    c.json(
      await acquireDesktopBrowserControl(
        deps,
        desktopBrowserAcquireRequestSchema.parse(input),
      ),
    ),
  );
  post(routes.openConnection, async (c, input) => {
    c.header("Cache-Control", "no-store");
    return c.json(await openDesktopBrowserConnection(deps, input));
  });
  post(routes.releaseControl, async (c, input) => {
    await releaseDesktopBrowserControl(deps, input);
    return c.json(operationComplete());
  });
  post(routes.captureTab, async (c, input) => {
    c.header("Cache-Control", "no-store");
    return c.json(await captureDesktopBrowserTab(deps, input));
  });
  post(routes.revealTab, async (c, input) => {
    await desktopBrowserTabAction(deps, input, "reveal");
    return c.json(operationComplete());
  });
  post(routes.closeTab, async (c, input) => {
    await desktopBrowserTabAction(deps, input, "close");
    return c.json(operationComplete());
  });
  post(routes.listImportSources, async (c, input) =>
    c.json(await listDesktopBrowserImportSources(deps, input)),
  );
  post(routes.importCookies, async (c, input) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await importDesktopBrowserCookies(
        deps,
        desktopBrowserImportCookiesRequestSchema.parse(input),
      ),
    );
  });
  post(routes.listLogins, async (c, input) =>
    c.json(
      await listDesktopBrowserLogins(
        deps,
        desktopBrowserInstanceRequestSchema.parse(input),
      ),
    ),
  );
  post(routes.signIn, async (c, input) =>
    c.json(
      await signInDesktopBrowser(
        deps,
        desktopBrowserSignInRequestSchema.parse(input),
      ),
    ),
  );
  post(routes.updateLogin, async (c, input) =>
    c.json(
      await updateDesktopBrowserLogin(
        deps,
        desktopBrowserUpdateLoginRequestSchema.parse(input),
      ),
    ),
  );
  post(routes.openLoginForm, async (c, input) => {
    await openDesktopBrowserLoginForm(
      deps,
      desktopBrowserOpenLoginFormRequestSchema.parse(input),
    );
    return c.json(operationComplete());
  });
}
