import { useTranslate } from "./language";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon, type IconName } from "@/components/ui/icon";
import { COARSE_POINTER_ICON_SIZE_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { LIST_HOVER_TRANSITION } from "@/components/ui/motion";
import {
  OPTION_BASE_CLASS_NAME,
  OPTION_INTERACTIVE_CLASS_NAME,
  OPTION_MENU_CONTENT_CLASS_NAME,
  OPTION_MUTED_CLASS_NAME,
  OPTION_TRIGGER_CONTENT_CLASS_NAME,
} from "@/components/ui/option-display";
import { cn } from "@/lib/utils";
import type {
  ExperimentalComposerFollowUpBehavior,
  ExperimentalComposerFollowUpBehaviorKind,
} from "@pult/plugin-sdk/app";

const FOLLOW_UP_BEHAVIOR_CHOICES: readonly {
  value: ExperimentalComposerFollowUpBehaviorKind;
  label: string;
  description: string;
  icon: IconName;
}[] = [
  {
    value: "queue",
    label: "Queue",
    description: "Send after the current turn ends.",
    icon: "ListEnd",
  },
  {
    value: "steer",
    label: "Steer",
    description: "Add to the current turn now.",
    icon: "CornerDownRight",
  },
  {
    value: "interrupt",
    label: "Interrupt",
    description: "Stop the current turn and send this next.",
    icon: "Square",
  },
];

export function ComposerFollowUpBehaviorSwitch({
  behavior,
  disabled,
}: {
  behavior: ExperimentalComposerFollowUpBehavior;
  disabled: boolean;
}) {
  const t = useTranslate();
  const switchLabel = t("While the agent works");
  const selected =
    FOLLOW_UP_BEHAVIOR_CHOICES.find(
      (choice) => choice.value === behavior.value,
    ) ?? FOLLOW_UP_BEHAVIOR_CHOICES[0]!;
  const changed = behavior.value !== behavior.defaultValue;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-promptbox-follow-up-behavior={selected.value}
          aria-label={`${switchLabel}: ${t(selected.label)}`}
          disabled={disabled}
          className={cn(
            OPTION_BASE_CLASS_NAME,
            OPTION_INTERACTIVE_CLASS_NAME,
            LIST_HOVER_TRANSITION,
            !changed && OPTION_MUTED_CLASS_NAME,
            "h-6 max-md:pointer-coarse:h-11 max-md:pointer-coarse:px-2",
          )}
        >
          <span
            className={OPTION_TRIGGER_CONTENT_CLASS_NAME}
            title={`${switchLabel}: ${t(selected.label)} - ${t(selected.description)}`}
          >
            <Icon
              name={selected.icon}
              className={cn(
                "size-3.5 shrink-0",
                selected.value === "queue" && "-scale-x-100",
                selected.value === "interrupt" &&
                  "size-3 fill-current [&_*]:stroke-0",
              )}
            />
            <span className="min-w-0 truncate">{t(selected.label)}</span>
          </span>
          <Icon
            name="ChevronDown"
            className="size-3.5 shrink-0 text-subtle-foreground/75"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="top"
        className={cn(OPTION_MENU_CONTENT_CLASS_NAME, "max-w-72")}
        mobileTitle={switchLabel}
      >
        <DropdownMenuLabel>{switchLabel}</DropdownMenuLabel>
        {FOLLOW_UP_BEHAVIOR_CHOICES.map((choice) => (
          <DropdownMenuItem
            key={choice.value}
            onSelect={() => behavior.set(choice.value)}
            className={cn(
              "flex items-start justify-between gap-3 whitespace-normal",
              LIST_HOVER_TRANSITION,
            )}
          >
            <span className="flex min-w-0 flex-1 items-start gap-2">
              <Icon
                name={choice.icon}
                className={cn(
                  "size-4 shrink-0 max-md:pointer-coarse:mt-0.5",
                  choice.value === "queue" && "-scale-x-100",
                  choice.value === "interrupt" &&
                    "size-3.5 fill-current [&_*]:stroke-0",
                )}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {t(choice.label)}
                  {choice.value === behavior.defaultValue ? (
                    <span className="ml-1.5 font-normal text-muted-foreground">
                      {t("Default")}
                    </span>
                  ) : null}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                  {t(choice.description)}
                </span>
              </span>
            </span>
            <Icon
              name="Check"
              className={cn(
                COARSE_POINTER_ICON_SIZE_CLASS,
                "shrink-0",
                choice.value === behavior.value ? "opacity-100" : "opacity-0",
              )}
            />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
