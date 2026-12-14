import {
  cliCommand,
  PluginCliError,
  type PluginCliResult,
} from "@pult/plugin-sdk";
import {
  GUIDE_DIFF_MAX_CHARS,
  JOB_VARIABLES_MAX,
  type ChangedFile,
  type GuideState,
  type MergeRequestJob,
  type ReviewGuide,
} from "../contract.js";
import {
  canCancelJob,
  parseJobVariable,
  runConfirmation,
} from "../merge-request-view.js";
import type { Changes } from "./changes.js";
import type { CliActionHelpers } from "./cli-actions.js";
import type { ReviewGuides } from "./review-guide.js";

import type { ThreadMergeRequestViews } from "./thread-merge-request-views.js";

export interface ReviewCliDependencies {
  changes: Pick<Changes, "read" | "setViewed">;
  guides: Pick<ReviewGuides, "state" | "start" | "wait">;
  threadViews: Pick<ThreadMergeRequestViews, "threadMergeRequests">;
}

function shortSha(sha: string | null): string {
  return sha === null ? "unknown" : sha.slice(0, 8);
}

export function describeGuide(
  guide: ReviewGuide,
  stale: { headSha: string | null } | null,
): string[] {
  const lines = [
    `Review guide · commit ${shortSha(guide.headSha)}${guide.generatedBy === null ? "" : ` · by ${guide.generatedBy}`}`,
  ];
  if (stale !== null)
    lines.push(
      `! Made for an older commit; the merge request is now at ${shortSha(stale.headSha)}. Run with --regenerate for a fresh guide.`,
    );
  guide.steps.forEach((step, index) => {
    lines.push("", `${index + 1}. ${step.title}`);
    if (step.why.length > 0) lines.push(`   ${step.why}`);
    for (const file of step.files)
      lines.push(
        `   ${file.path}: ${file.hunks.map((hunk) => hunk.header.replace(/^(@@[^@]*@@).*$/, "$1")).join(", ")}`,
      );
  });
  return lines;
}

function describeChangedFile(file: ChangedFile): string {
  const mark = file.viewed ? "[x]" : "[ ]";
  const notes = [
    `+${file.additions} -${file.deletions}`,
    ...(file.status === "modified" ? [] : [file.status]),
    ...(file.tooLarge ? ["diff too large"] : []),
    ...(file.changedSinceViewed ? ["changed since viewed"] : []),
  ];
  return `${mark} ${file.path}\t${notes.join(", ")}`;
}

export function createReviewCli(
  helpers: CliActionHelpers,
  dependencies: ReviewCliDependencies,
) {
  const { service, resolveKey, guarded, ok, json } = helpers;
  const refOptions = {
    app: helpers.appOption,
    source: helpers.sourceOption,
    json: helpers.jsonOption,
  };
  const jobPositional = {
    name: "job",
    description: "Job id or job name from `pult mr jobs`",
    required: true,
  } as const;

  async function findJob(key: string, argument: string) {
    const detail = await service.mergeRequestDetail(key);
    const job = /^\d+$/.test(argument)
      ? detail.jobs.find((entry) => entry.id === Number(argument))
      : detail.jobs.filter((entry) => entry.name === argument).at(-1);
    if (job === undefined)
      throw new PluginCliError(
        `No job "${argument}" in the head pipeline. Run \`pult mr jobs\` to list them.`,
        { code: "mr_unknown_job" },
      );
    return { detail, job };
  }

  function jobLine(verb: string, job: MergeRequestJob): string {
    return `${verb} ${job.name}: job ${job.id} is ${job.status}.`;
  }

  async function printGuide(
    state: GuideState,
    asJson: boolean,
  ): Promise<PluginCliResult> {
    if (asJson) return json({ guide: state });
    switch (state.state) {
      case "ready":
        return ok(
          describeGuide(
            state.guide,
            state.stale ? { headSha: state.headSha } : null,
          ).join("\n"),
        );
      case "too_large":
        throw new PluginCliError(
          `The diff is too large for a guide: ${state.chars} characters, the limit is ${GUIDE_DIFF_MAX_CHARS}.`,
          { code: "mr_guide_too_large" },
        );
      case "failed":
        throw new PluginCliError(`The guide failed: ${state.message}`, {
          code: "mr_guide_failed",
        });
      case "generating":
        return ok("The guide is still being generated. Run the command again.");
      case "none":
        return ok("No guide yet. Run with --generate to make one.");
    }
  }

  return {
    guide: cliCommand({
      summary:
        "Show a merge request's review guide: reading steps over its diff",
      description:
        "The guide orders the diff into reading steps, each with a title, why it comes at this point, and its files and hunks. It is made on request only, by the default agent in a hidden helper thread, and cached per head commit. Without flags this command only prints the current guide or its state. --generate makes one when none exists (or the last attempt failed) and waits for it (up to 10 minutes); --regenerate makes a new one even if one exists. A guide made for an older commit is printed with a warning. --json returns the guide state with every hunk's patch.",
      positionals: [helpers.refPositional],
      options: {
        ...refOptions,
        generate: {
          type: "boolean",
          description: "Generate a guide if none exists, and wait for it",
        },
        regenerate: {
          type: "boolean",
          description: "Generate a new guide even if one exists",
        },
      },
      constraints: [
        { kind: "at-most-one", options: ["generate", "regenerate"] },
      ],
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          let state = await dependencies.guides.state(key);
          const requested =
            input.options.regenerate === true ||
            (input.options.generate === true &&
              (state.state === "none" || state.state === "failed"));
          if (
            requested ||
            (input.options.generate === true && state.state === "generating")
          ) {
            if (state.state !== "generating")
              state = await dependencies.guides.start(
                key,
                input.options.regenerate === true,
              );
            await dependencies.guides.wait(key);
            state = await dependencies.guides.state(key);
          }
          return printGuide(state, input.options.json === true);
        });
      },
    }),
    viewed: cliCommand({
      summary: "List changed files with your Viewed marks, or mark files",
      description:
        "Without --set or --unset, lists the merge request's changed files: [x] viewed, [ ] not yet, and files changed since you marked them. --file with --set marks files as viewed and --unset clears the marks. Marks are kept in Pult for your GitLab user and are cleared by a push that changes the file.",
      positionals: [helpers.refPositional],
      options: {
        ...refOptions,
        file: {
          type: "string",
          repeatable: true,
          description: "Changed file path (repeatable)",
        },
        set: { type: "boolean", description: "Mark the files as viewed" },
        unset: { type: "boolean", description: "Clear the files' marks" },
      },
      constraints: [
        { kind: "at-most-one", options: ["set", "unset"] },
        { kind: "requires", option: "set", needs: ["file"] },
        { kind: "requires", option: "unset", needs: ["file"] },
      ],
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const files = input.options.file;
          if (input.options.set === true || input.options.unset === true) {
            const progress = await dependencies.changes.setViewed(
              key,
              files,
              input.options.set === true,
            );
            return input.options.json
              ? json({ key, progress })
              : ok(
                  `${input.options.set === true ? "Marked" : "Cleared"} ${files.length} file${files.length === 1 ? "" : "s"}. ${progress.viewed} of ${progress.total} files viewed.`,
                );
          }
          if (files.length > 0)
            throw new PluginCliError("Pass --set or --unset with --file.", {
              code: "mr_invalid",
            });
          const changes = await dependencies.changes.read(key);
          if (input.options.json) return json({ key, ...changes });
          if (changes.files.length === 0) return ok("No changed files.");
          return ok(
            [
              `${changes.progress.viewed} of ${changes.progress.total} files viewed`,
              ...(changes.complete
                ? []
                : ["… only the first files of a very large diff were read"]),
              ...changes.files.map(describeChangedFile),
            ].join("\n"),
          );
        });
      },
    }),
    run: cliCommand({
      summary: "Run a manual job of the head pipeline (needs api scope)",
      description: `Pass CI/CD variables with --var KEY=value (up to ${JOB_VARIABLES_MAX}). A job in a stage from the confirm-stages display setting (deploy, production and release by default) needs --yes; without it the command names the environment and branch and exits with mr_confirmation_required. GitLab's permission errors are printed as they are.`,
      positionals: [helpers.refPositional, jobPositional],
      options: {
        ...refOptions,
        var: {
          type: "string",
          repeatable: true,
          description: "CI/CD variable KEY=value (repeatable)",
        },
        yes: {
          type: "boolean",
          description: "Confirm a run in a deploy-like stage",
        },
      },
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const variables = input.options.var.map((raw) => {
            const parsed = parseJobVariable(raw);
            if (parsed === null)
              throw new PluginCliError(
                `"${raw}" is not KEY=value with a variable name like DEPLOY_TARGET.`,
                { code: "mr_invalid" },
              );
            return parsed;
          });
          if (variables.length > JOB_VARIABLES_MAX)
            throw new PluginCliError(
              `Pass at most ${JOB_VARIABLES_MAX} variables.`,
              { code: "mr_invalid" },
            );
          const { detail, job } = await findJob(key, input.positionals.job);
          const display = (await service.settingsView()).display;
          const confirmation = runConfirmation(
            job,
            detail.mergeRequest.sourceBranch,
            display.confirmStages,
          );
          if (confirmation !== null && input.options.yes !== true)
            throw new PluginCliError(
              `${job.name} deploys ${confirmation.branch} to ${confirmation.environment}. Run again with --yes to start it.`,
              { code: "mr_confirmation_required" },
            );
          const played = await service.playJob({
            key,
            jobId: job.id,
            variables,
            confirm: confirmation !== null,
          });
          return input.options.json
            ? json({ key, job: played })
            : ok(jobLine("Started", played));
        });
      },
    }),
    cancel: cliCommand({
      summary: "Cancel a running job, or the whole head pipeline",
      description:
        "With a job, cancels that job; without one, cancels every running job of the head pipeline. Needs a token with api scope.",
      positionals: [
        helpers.refPositional,
        { ...jobPositional, required: false },
      ],
      options: refOptions,
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const argument = input.positionals.job;
          if (argument === undefined) {
            const pipeline = await service.pipelineAction(key, "cancel");
            return input.options.json
              ? json({ key, pipeline })
              : ok(`Canceled pipeline #${pipeline.id}: ${pipeline.status}.`);
          }
          const { job } = await findJob(key, argument);
          if (!canCancelJob(job))
            throw new PluginCliError(
              `${job.name} is ${job.status}; only running, pending or created jobs can be canceled.`,
              { code: "mr_invalid" },
            );
          const canceled = await service.cancelJob(key, job.id);
          return input.options.json
            ? json({ key, job: canceled })
            : ok(jobLine("Canceled", canceled));
        });
      },
    }),
    "pipeline retry": cliCommand({
      summary: "Retry the failed and canceled jobs of the head pipeline",
      positionals: [helpers.refPositional],
      options: refOptions,
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const pipeline = await service.pipelineAction(key, "retry");
          return input.options.json
            ? json({ key, pipeline })
            : ok(`Retrying pipeline #${pipeline.id}: ${pipeline.status}.`);
        });
      },
    }),
    "pipeline run": cliCommand({
      summary: "Start a new merge request pipeline",
      positionals: [helpers.refPositional],
      options: refOptions,
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const pipeline = await service.pipelineAction(key, "run");
          return input.options.json
            ? json({ key, pipeline })
            : ok(
                `Started pipeline #${pipeline.id} (${pipeline.status}): ${pipeline.webUrl}`,
              );
        });
      },
    }),
    "pipeline cancel": cliCommand({
      summary: "Cancel the running jobs of the head pipeline",
      positionals: [helpers.refPositional],
      options: refOptions,
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const pipeline = await service.pipelineAction(key, "cancel");
          return input.options.json
            ? json({ key, pipeline })
            : ok(`Canceled pipeline #${pipeline.id}: ${pipeline.status}.`);
        });
      },
    }),
  };
}
