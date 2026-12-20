import { z } from "zod";
import type { UsageProvider } from "./usage-schema.js";

export const comparisonSchema = z.strictObject({
  period: z.enum(["five-hour", "weekly"]),
  sort: z.enum(["usage", "reset"]),
  highOnly: z.boolean(),
});

export type Comparison = z.infer<typeof comparisonSchema>;

export function compareAccounts(
  accounts: readonly UsageProvider[],
  { period, sort, highOnly }: Comparison,
) {
  return accounts
    .flatMap((account) => {
      if (account.usage?.status === "not_installed") return [];
      const quota =
        account.usage?.status === "ok"
          ? (account.usage.windows.find(
              (window) => window.kind === period && window.model === null,
            ) ?? null)
          : null;
      if (highOnly && (!quota || quota.usedPercent < 80)) return [];
      const reset = Date.parse(quota?.resetsAt ?? "");
      const rank =
        sort === "usage"
          ? quota
            ? -quota.usedPercent
            : Infinity
          : Number.isFinite(reset)
            ? reset
            : Infinity;
      return [{ account, quota, rank }];
    })
    .sort((a, b) =>
      a.rank === b.rank ? Number(!a.quota) - Number(!b.quota) : a.rank - b.rank,
    );
}
