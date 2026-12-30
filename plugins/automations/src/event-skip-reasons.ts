export const EVENT_SKIP_REASONS = {
  none: "no new events",
  remembered: "current events remembered, new ones start the agent",
  limit: "daily run limit reached",
  changed: "the automation changed during the check",
} as const;
