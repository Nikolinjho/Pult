import { outputJson } from "../command-result.js";
import { Command } from "commander";
import { createGuideArea } from "@pult/sdk/node";
import { action, CliUsageError } from "../action.js";
import { CORE_COMMAND_GROUPS } from "../command-groups.js";
import { createCliPultSdk } from "../client.js";
import { runGuideFeatures } from "./guide-features.js";

interface GuideCommandOptions {
  json?: boolean;
  new?: boolean;
  section?: string;
}

export interface GuideCommandIndexEntry {
  aliases: string[];
  arguments: string;
  description: string;
  options: string[];
  path: string;
}

function argumentUsage(command: Command): string {
  return command.registeredArguments
    .map((argument) => {
      const name = `${argument.name()}${argument.variadic ? "..." : ""}`;
      return argument.required ? `<${name}>` : `[${name}]`;
    })
    .join(" ");
}

function collectCommandIndex(
  command: Command,
  prefix: readonly string[],
): GuideCommandIndexEntry[] {
  return command.commands.flatMap((child) => {
    if (child.name() === "help") return [];
    const path = [...prefix, child.name()];
    const nested = collectCommandIndex(child, path);
    if (nested.length > 0) return nested;
    return [
      {
        aliases: child.aliases(),
        arguments: argumentUsage(child),
        description: child.description(),
        options: child.options
          .filter((option) => !option.hidden)
          .map((option) => option.flags.replace(/^-\w, /u, "")),
        path: path.join(" "),
      },
    ];
  });
}

export async function buildCommandIndex(
  group: string | undefined,
): Promise<GuideCommandIndexEntry[]> {
  const program = new Command();
  const deps = {
    getUrl: () => "",
    getContext: () => ({ serverUrl: "" }),
  };
  for (const entry of CORE_COMMAND_GROUPS) {
    const register = await entry.load();
    register(program, deps);
  }
  const entries = collectCommandIndex(program, []);
  if (group === undefined) return entries;
  const filtered = entries.filter(
    (entry) => entry.path === group || entry.path.startsWith(`${group} `),
  );
  if (filtered.length === 0) {
    throw new CliUsageError({
      code: "invalid_value",
      hint: `Command groups: ${CORE_COMMAND_GROUPS.map((entry) => entry.name).join(", ")}`,
      message: `Unknown command group '${group}'.`,
    });
  }
  return filtered;
}

function formatCommandIndexLine(
  entry: GuideCommandIndexEntry,
  withOptions: boolean,
): string {
  const names = [entry.path, ...entry.aliases.map((alias) => `|${alias}`)];
  const head = [`pult ${names.join("")}`, entry.arguments]
    .filter((part) => part.length > 0)
    .join(" ");
  const options =
    withOptions && entry.options.length > 0
      ? `  ${entry.options.map((option) => `[${option}]`).join(" ")}`
      : "";
  return `${head}${options}\n    ${entry.description}`;
}

function rejectFeatureFilters(opts: GuideCommandOptions): void {
  if (opts.new === true || opts.section !== undefined) {
    throw new CliUsageError({
      code: "invalid_value",
      hint: "Use them with `pult guide features`.",
      message: "--new and --section apply to `pult guide features` only.",
    });
  }
}

export function registerGuideCommand(
  program: Command,
  getUrl: () => string = () => "",
): void {
  program
    .command("guide [chapter] [args...]")
    .description(
      "Show the Pult system overview and CLI guide; `pult guide commands [group]` lists every core command on one page; `pult guide features` lists what's in Pult with your explored marks, and `pult guide features done|undone <id>` changes one",
    )
    .option("--json", "Print machine-readable JSON output")
    .option(
      "--new",
      "With features: only features added since you last opened What's in Pult",
    )
    .option(
      "--section <section>",
      "With features: only one section, such as Threads",
    )
    .action(
      action(
        async (
          chapter: string | undefined,
          rest: string[],
          opts: GuideCommandOptions,
        ) => {
          if (chapter === "features") {
            await runGuideFeatures({
              sdk: () => createCliPultSdk(getUrl()),
              rest,
              options: opts,
            });
            return;
          }
          rejectFeatureFilters(opts);
          const [group, ...extra] = rest;
          if (
            extra.length > 0 ||
            (chapter !== "commands" && group !== undefined)
          ) {
            throw new CliUsageError({
              code: "invalid_value",
              hint: "Run `pult guide` for the chapter list.",
              message: `Unexpected argument '${[group, ...extra].join(" ")}'.`,
            });
          }
          if (chapter === "commands") {
            const commands = await buildCommandIndex(group);
            if (outputJson(opts, { chapter, commands })) return;
            const lines = commands.map((entry) =>
              formatCommandIndexLine(entry, group !== undefined),
            );
            console.log(lines.join("\n"));
            if (group === undefined) {
              console.log(
                "\nRun `pult guide commands <group>` (for example `pult guide commands thread`) to include every option. Commands contributed by plugins are listed by `pult plugin list`.",
              );
            }
            return;
          }
          const rendered = createGuideArea().render({ chapter });
          if (chapter) {
            if (outputJson(opts, rendered)) return;
            console.log(rendered.content);
            return;
          }

          if (outputJson(opts, { overview: rendered.content })) return;
          console.log(rendered.content);
        },
      ),
    );
}
