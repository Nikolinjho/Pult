import { writeFile } from "node:fs/promises";
import { Command } from "commander";
import type {
  ExperimentalDesktopBrowserImportOutcome,
  ExperimentalDesktopBrowserImportSources,
  ExperimentalDesktopBrowserLogins,
  ExperimentalDesktopBrowserScope,
  ExperimentalDesktopBrowserSignInOutcome,
} from "@pult/sdk";
import {
  DESKTOP_BROWSER_IMPORT_FAILURE_COPY,
  desktopBrowserImportSourceIdSchema,
} from "@pult/host-daemon-contract";
import { action } from "../action.js";
import { createCliPultSdk } from "../client.js";
import { getPluginCliDispatcher } from "../plugin-cli-proxy.js";
import {
  printJsonLine,
  reportCommandResult,
  type ReportableWithoutFailure,
} from "../command-result.js";

interface ScopeOptions {
  json?: boolean;
  host: string;
  instance: string;
  generation: string;
  thread: string;
}
function scope(options: ScopeOptions): ExperimentalDesktopBrowserScope {
  return {
    hostId: options.host,
    instanceId: options.instance,
    generation: options.generation,
    threadId: options.thread,
  };
}
interface InstanceOptions {
  json?: boolean;
  host: string;
  instance: string;
  generation: string;
}
function instanceScoped(command: Command) {
  return command
    .requiredOption("--host <id>", "Browser host ID")
    .requiredOption("--instance <id>", "Desktop window instance ID")
    .requiredOption("--generation <id>", "Desktop connection generation")
    .option("--json", "Print machine-readable JSON output");
}
export function formatImportSources(
  result: ExperimentalDesktopBrowserImportSources,
): string {
  const lines = result.sources.map((source) => {
    const status = source.unavailable ?? "ready";
    const profiles = source.profiles
      .map(
        (profile) =>
          `${profile.directory}${
            profile.name === profile.directory ? "" : ` "${profile.name}"`
          }${profile.cookieCount === undefined ? "" : ` (${profile.cookieCount})`}`,
      )
      .join(", ");
    return `${source.id}  ${status}  ${profiles}`.trimEnd();
  });
  return lines.join("\n") || "No importable browsers found";
}
export function formatImportOutcome(
  outcome: ExperimentalDesktopBrowserImportOutcome,
): string {
  if (!outcome.ok)
    return `Import failed: ${DESKTOP_BROWSER_IMPORT_FAILURE_COPY[outcome.reason]}`;
  const skipped =
    outcome.skipped > 0
      ? `, skipped ${outcome.skipped}${
          outcome.skippedDomains.length > 0
            ? ` (${outcome.skippedDomains.join(", ")})`
            : ""
        }`
      : "";
  return `Imported ${outcome.imported} cookies${skipped}`;
}
function formatLogins(result: ExperimentalDesktopBrowserLogins): string {
  const lines = result.logins.map((login) => {
    const state =
      login.status.state === "needs-user"
        ? `needs-user (${login.status.reason})`
        : login.status.state;
    return `${login.origin}  ${login.enabled ? "enabled" : "disabled"}  ${state}`;
  });
  return lines.join("\n") || "No saved sign-ins";
}
function webAddress(value: string): URL {
  const url = URL.parse(value);
  if (
    !url ||
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password
  )
    throw new Error(
      "Expected a full http(s) address without a username or password",
    );
  return url;
}
function signInFailure(
  result: ExperimentalDesktopBrowserSignInOutcome["result"],
  origin: string,
  formOpened: boolean,
) {
  switch (result) {
    case "signed-in":
      return null;
    case "needs-user":
      return {
        message: `Could not sign in to ${origin}. The site needs the user, does not open, or has automatic sign-in turned off.`,
        code: "browser_sign_in_needs_user",
        hint: "Run `pult browser logins list` to see the state. If it is `needs-user`, ask the user to sign in from the Pult window.",
      };
    case "not-saved":
      return {
        message: `No saved sign-in for ${origin}`,
        code: "browser_login_not_saved",
        hint: formOpened
          ? "The sign-in form is open in the Pult window. Ask the user to complete it, then open the page again."
          : `Run \`pult browser logins add ${origin}\` and ask the user to fill in the form.`,
      };
  }
}
function scoped(command: Command) {
  return command
    .requiredOption("--host <id>", "Browser host ID")
    .requiredOption("--instance <id>", "Desktop window instance ID")
    .requiredOption("--generation <id>", "Desktop connection generation")
    .requiredOption("--thread <id>", "Owning thread ID")
    .option("--json", "Print machine-readable JSON output");
}
function print<const T>(
  value: T & ReportableWithoutFailure<T>,
  options: { json?: boolean },
  summary: string,
) {
  if (options.json) printJsonLine<T>(value);
  else console.log(summary);
}

export function registerBrowserCommands(
  program: Command,
  getUrl: () => string,
) {
  const browser = program
    .command("browser")
    .description("Experimental built-in desktop browser control");
  const api = () => createCliPultSdk(getUrl()).experimental_desktopBrowsers;
  browser
    .command("instances")
    .description("List connected desktop windows on a host")
    .requiredOption("--host <id>", "Browser host ID")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (options: { host: string; json?: boolean }) => {
        const result = await api().listInstances({ hostId: options.host });
        print(
          result,
          options,
          result.instances
            .map(
              (instance) =>
                `${instance.instanceId}  ${instance.generation}  ${instance.label}`,
            )
            .join("\n") || "No connected desktop windows",
        );
      }),
    );
  scoped(
    browser.command("tabs").description("List a thread's native browser tabs"),
  ).action(
    action(async (options: ScopeOptions) => {
      const result = await api().listTabs(scope(options));
      print(
        result,
        options,
        result.tabs
          .map(
            (tab) =>
              `${tab.tabId}  ${tab.title || tab.url}  ${tab.control?.controllerLabel ?? "Available"}`,
          )
          .join("\n") || "No browser tabs in this thread",
      );
    }),
  );
  scoped(
    browser
      .command("create")
      .description("Create a tab in the Pult browser profile"),
  )
    .option("--url <url>", "Initial HTTP(S) URL; defaults to about:blank")
    .option("--reveal", "Show the new native tab")
    .action(
      action(
        async (options: ScopeOptions & { url?: string; reveal?: boolean }) => {
          const result = await api().createTab({
            ...scope(options),
            ...(options.url === undefined ? {} : { url: options.url }),
            ...(options.reveal ? { presentation: "reveal" } : {}),
          });
          print(result, options, `Created tab ${result.tab.tabId}`);
        },
      ),
    );
  scoped(
    browser
      .command("acquire <tabIds...>")
      .description("Acquire exclusive, expiring control of selected tabs"),
  )
    .requiredOption("--controller <label>", "Visible controller name")
    .option(
      "--ttl-ms <ms>",
      "Lease duration; defaults to five minutes, maximum thirty",
    )
    .action(
      action(
        async (
          tabIds: string[],
          options: ScopeOptions & {
            controller: string;
            ttlMs?: string;
          },
        ) => {
          const result = await api().acquireControl({
            ...scope(options),
            tabIds,
            controllerLabel: options.controller,
            ...(options.ttlMs === undefined
              ? {}
              : { ttlMs: Number(options.ttlMs) }),
          });
          print(
            result,
            options,
            `Control lease ${result.leaseId} expires ${new Date(result.expiresAt).toISOString()}`,
          );
        },
      ),
    );
  scoped(
    browser
      .command("connection <leaseId>")
      .description("Write private CDP connection JSON to a new local file"),
  )
    .requiredOption(
      "--output <file>",
      "New credential file (mode 0600); endpoint works only on browser host",
    )
    .action(
      action(
        async (leaseId: string, options: ScopeOptions & { output: string }) => {
          const connection = await api().openConnection({
            ...scope(options),
            leaseId,
          });
          await writeFile(options.output, JSON.stringify(connection), {
            mode: 0o600,
            flag: "wx",
          });
          print(
            {
              path: options.output,
              hostId: connection.hostId,
              expiresAt: connection.expiresAt,
            },
            options,
            `Wrote private connection to ${options.output}`,
          );
        },
      ),
    );
  scoped(
    browser
      .command("release <leaseId>")
      .description("Stop automation and keep tabs open"),
  ).action(
    action(async (leaseId: string, options: ScopeOptions) => {
      print(
        await api().releaseControl({ ...scope(options), leaseId }),
        options,
        "Released browser control",
      );
    }),
  );
  for (const name of ["reveal", "close"] as const) {
    scoped(
      browser
        .command(`${name} <tabId>`)
        .description(
          name === "close"
            ? "Close a native tab"
            : "Reveal a native tab in its desktop window",
        ),
    ).action(
      action(async (tabId: string, options: ScopeOptions) => {
        const input = { ...scope(options), tabId };
        print(
          await (name === "close"
            ? api().closeTab(input)
            : api().revealTab(input)),
          options,
          `${name === "close" ? "Closed" : "Revealed"} tab ${tabId}`,
        );
      }),
    );
  }
  scoped(
    browser
      .command("capture <tabId>")
      .description("Save a native tab screenshot without focusing it"),
  )
    .requiredOption("--output <file>", "New local JPEG file")
    .action(
      action(
        async (tabId: string, options: ScopeOptions & { output: string }) => {
          const capture = await api().captureTab({ ...scope(options), tabId });
          await writeFile(
            options.output,
            Buffer.from(capture.base64, "base64"),
            { flag: "wx", mode: 0o600 },
          );
          print(
            { path: options.output, mimeType: capture.mimeType },
            options,
            `Saved screenshot to ${options.output}`,
          );
        },
      ),
    );
  instanceScoped(
    browser
      .command("import-sources")
      .description(
        "List browsers on the desktop host whose cookies can be imported",
      ),
  ).action(
    action(async (options: InstanceOptions) => {
      const result = await api().listImportSources({
        hostId: options.host,
        instanceId: options.instance,
        generation: options.generation,
      });
      print(result, options, formatImportSources(result));
    }),
  );
  instanceScoped(
    browser
      .command("import-cookies")
      .description(
        "Copy signed-in cookies from an installed browser into the Pult browser",
      ),
  )
    .requiredOption(
      "--from <source>",
      "Source browser ID from `pult browser import-sources`",
    )
    .requiredOption(
      "--profile <directory>",
      "Source profile directory as printed by `pult browser import-sources`",
    )
    .action(
      action(
        async (
          options: InstanceOptions & {
            from: string;
            profile: string;
          },
        ) => {
          const outcome = await api().importCookies({
            hostId: options.host,
            instanceId: options.instance,
            generation: options.generation,
            sourceId: desktopBrowserImportSourceIdSchema.parse(options.from),
            sourceProfileDirectory: options.profile,
          });
          reportCommandResult(options, outcome, {
            text: outcome.ok ? [formatImportOutcome(outcome)] : [],
            failure: outcome.ok
              ? null
              : {
                  message: formatImportOutcome(outcome),
                  code: "browser_cookie_import_failed",
                  hint: null,
                },
          });
        },
      ),
    );
  const logins = browser
    .command("logins")
    .description("Sites the desktop browser signs in to automatically");
  const instanceInput = (options: InstanceOptions) => ({
    hostId: options.host,
    instanceId: options.instance,
    generation: options.generation,
  });
  instanceScoped(
    logins.command("list").description("List saved sites and their state"),
  ).action(
    action(async (options: InstanceOptions) => {
      const result = await api().listLogins(instanceInput(options));
      print(result, options, formatLogins(result));
    }),
  );
  instanceScoped(
    logins
      .command("sign-in <url>")
      .description(
        "Sign in to a saved site and wait for the result, up to 6 minutes if the user enters a one-time code; open the sign-in form if the site is not saved",
      ),
  ).action(
    action(async (url: string, options: InstanceOptions) => {
      const { origin, href } = webAddress(url);
      const outcome = await createCliPultSdk(
        getUrl(),
        undefined,
        getPluginCliDispatcher(),
      ).experimental_desktopBrowsers.signIn({
        ...instanceInput(options),
        origin,
      });
      const formOpened =
        outcome.result === "not-saved" &&
        (await api()
          .openLoginForm({ ...instanceInput(options), loginUrl: href })
          .then(
            () => true,
            () => false,
          ));
      const failure = signInFailure(outcome.result, origin, formOpened);
      const result =
        outcome.result === "not-saved" ? { ...outcome, formOpened } : outcome;
      reportCommandResult(options, result, {
        text: failure ? [] : [`Signed in to ${origin}`],
        failure,
      });
    }),
  );
  for (const [name, description, done] of [
    ["enable", "Turn automatic sign-in on for a saved site", "Enabled"],
    ["disable", "Turn automatic sign-in off for a saved site", "Disabled"],
    ["remove", "Delete a saved site and its password", "Removed"],
  ] as const) {
    instanceScoped(
      logins.command(`${name} <url>`).description(description),
    ).action(
      action(async (url: string, options: InstanceOptions) => {
        const { origin } = webAddress(url);
        const outcome = await api().updateLogin({
          ...instanceInput(options),
          origin,
          action: name,
        });
        reportCommandResult(options, outcome, {
          text: outcome.updated ? [`${done} ${origin}`] : [],
          failure: outcome.updated
            ? null
            : {
                message: `No saved sign-in for ${origin}`,
                code: "browser_login_not_saved",
                hint: null,
              },
        });
      }),
    );
  }
  instanceScoped(
    logins
      .command("add [url]")
      .description("Open the sign-in form in the Pult window"),
  ).action(
    action(async (url: string | undefined, options: InstanceOptions) => {
      const result = await api().openLoginForm({
        ...instanceInput(options),
        loginUrl: url === undefined ? null : webAddress(url).href,
      });
      print(result, options, "Opened the sign-in form in the Pult window");
    }),
  );
  scoped(
    browser
      .command("watch")
      .description(
        "Print changed tab snapshots every two seconds until interrupted",
      ),
  ).action(
    action(async (options: ScopeOptions) => {
      await new Promise<void>((resolve, reject) => {
        const subscription = api().subscribe({
          ...scope(options),
          onChange: (result) =>
            print(
              result,
              options,
              result.tabs
                .map(
                  (tab) =>
                    `${tab.tabId}  ${tab.title || tab.url}  ${tab.control?.controllerLabel ?? "Available"}`,
                )
                .join("\n") || "No browser tabs in this thread",
            ),
          onError(error) {
            cleanup();
            reject(error);
          },
        });
        const stop = () => {
          cleanup();
          resolve();
        };
        function cleanup() {
          subscription.dispose();
          process.off("SIGINT", stop);
          process.off("SIGTERM", stop);
        }
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
      });
    }),
  );
}
