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
      "Repositories whose merge requests appear in the dashboard, grouped by application.",
  },
  display: {
    id: "display",
    title: "Display",
    description: "Thread rows, review comments and refresh.",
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
} as const;
