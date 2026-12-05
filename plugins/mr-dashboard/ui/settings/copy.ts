export const SECTION_COPY = {
  sources: {
    id: "sources",
    title: "Sources",
    description:
      "Where merge requests come from. Requests run on the machine with the Pult server.",
  },
  applications: {
    id: "applications",
    title: "Applications",
    description:
      "Repositories whose merge requests appear in the dashboard. Every project with a synced merge request is one.",
  },
  display: {
    id: "display",
    title: "Display",
    description: "Thread rows, review comments, pipelines, job runs and refresh.",
  },
} as const;

export const DISPLAY_SETTING_COPY = {
  showOnThreadRows: {
    label: "Merge request on thread rows",
    description:
      "Badge under the thread title, matched by the environment's branch.",
  },
  openComments: {
    label: "Open comments",
    description: "Where a click on a review comment leads.",
  },
  refreshInterval: {
    label: "Refresh interval",
    description: "Running pipelines are checked every 30 seconds.",
  },
  hiddenStages: {
    label: "Hidden pipeline stages",
    description:
      "Comma-separated stages shown collapsed in the pipeline and left out of watch failures, unless only they failed.",
  },
  collapseOlderThan: {
    label: "Collapse merge requests older than",
    description:
      "Merge requests with no activity for longer go into Older at the end of each application. 0 turns it off.",
  },
  confirmStages: {
    label: "Confirm runs in stages",
    description:
      "Comma-separated stages whose manual jobs ask for confirmation, naming the environment and branch, before they run.",
  },
} as const;

export const ORIGIN_LABEL = {
  project: "Pult project",
  extra: "Added",
  discovered: "From merge requests",
} as const;
