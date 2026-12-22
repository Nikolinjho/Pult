import { useRef, useState, type ReactElement } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { isNonImeKey } from "@/lib/ime-keyboard";
import { useTasksRpc } from "../shell/data.js";
import type { Label } from "../shared/contract.js";
import { errorMessage } from "../shared/errors.js";
import { useTaskLanguage } from "./language.js";
import { DEFAULT_COLOR } from "./manage/shared.js";

export function LabelPicker({
  projectId,
  labels,
  selected,
  onToggle,
  children,
}: {
  projectId: string;
  labels: readonly Label[];
  selected: readonly string[];
  onToggle: (id: string) => void;
  children: ReactElement;
}) {
  const { russian } = useTaskLanguage();
  const rpc = useTasksRpc();
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const createButton = useRef<HTMLButtonElement>(null);
  const name = query.trim();
  const searchLabel = russian ? "Добавить метки" : "Add labels";

  const create = async () => {
    if (!name || creating) return;
    setCreating(true);
    setError(null);
    try {
      const { label } = await rpc.call("createLabel", {
        projectId,
        name,
        color: DEFAULT_COLOR,
      });
      onToggle(label.id);
      setQuery("");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Popover
      onOpenChange={() => {
        setQuery("");
        setError(null);
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <Command label={searchLabel}>
          <CommandInput
            placeholder={`${searchLabel}…`}
            className="focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
            value={query}
            readOnly={creating}
            onValueChange={(value) => {
              setQuery(value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (!createButton.current || !isNonImeKey(event, "Enter")) return;
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) void create();
            }}
          />
          <CommandList className="overscroll-contain">
            <CommandEmpty className={name ? "p-1 text-left" : undefined}>
              {name ? (
                <button
                  ref={createButton}
                  type="button"
                  disabled={creating}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                  onClick={() => void create()}
                >
                  <Icon name="Plus" className="size-3.5 shrink-0" />
                  <span className="wrap-anywhere">
                    {russian ? `Создать «${name}»` : `Create “${name}”`}
                  </span>
                </button>
              ) : russian ? (
                "В проекте пока нет меток."
              ) : (
                "No labels in this project."
              )}
            </CommandEmpty>
            <CommandGroup>
              {labels.map((label) => (
                <CommandItem
                  key={label.id}
                  value={label.name}
                  onSelect={() => onToggle(label.id)}
                >
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: label.color }}
                  />
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {label.name}
                  </span>
                  {selected.includes(label.id) && (
                    <>
                      <span className="sr-only">
                        {russian ? "Выбрано" : "Selected"}
                      </span>
                      <Icon name="Check" className="size-3.5 shrink-0" />
                    </>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {error && (
            <p
              role="alert"
              className="wrap-anywhere p-2 text-xs text-destructive-text"
            >
              {russian
                ? "Не удалось создать метку. Попробуй ещё раз."
                : "Couldn't create the label. Try again."}{" "}
              {error}
            </p>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
