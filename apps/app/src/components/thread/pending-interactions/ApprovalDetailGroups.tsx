import { cn } from "@pult/shared-ui/lib/utils";
import type { ApprovalDetailGroup } from "./approval-request-view";

export function ApprovalDetailGroups({
  className,
  groups,
}: {
  className?: string;
  groups: readonly ApprovalDetailGroup[];
}) {
  return (
    <dl
      data-testid="approval-detail-groups"
      className={cn("grid min-w-0 max-w-full gap-2 text-xs", className)}
    >
      {groups.map((group) => (
        <div key={group.id} data-group={group.id} className="min-w-0">
          <dt className="text-muted-foreground">{group.label}</dt>
          {group.items.map((item, index) => (
            <dd
              key={`${index}:${item}`}
              className={cn(
                "mt-0.5 wrap-anywhere text-foreground",
                group.isMonospace && "font-mono",
              )}
            >
              {item}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}
