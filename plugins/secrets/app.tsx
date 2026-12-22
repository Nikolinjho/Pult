import { useMemo, useState } from "react";
import {
  definePluginApp,
  experimental_useUiPreference,
  type PluginPendingInteractionProps,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Loading03Icon from "@hugeicons/core-free-icons/Loading03Icon";
import ViewIcon from "@hugeicons/core-free-icons/ViewIcon";
import ViewOffSlashIcon from "@hugeicons/core-free-icons/ViewOffSlashIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  SECRET_REQUEST_RENDERER_ID,
  secretRequestPayloadSchema,
  secretRequestResponseSchema,
} from "./src/secret-request.js";
import { reconcileDotenv } from "./src/dotenv.js";

function SecretRequestInteraction({
  interaction,
  submit,
  cancel,
}: PluginPendingInteractionProps) {
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const parsed = useMemo(
    () => secretRequestPayloadSchema.safeParse(interaction.payload),
    [interaction.payload],
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [pendingAction, setPendingAction] = useState<
    "submit" | "cancel" | null
  >(null);
  const busy = pendingAction !== null;
  const [formError, setFormError] = useState<{
    name: string;
    reason: "invalid" | "dotenv";
  } | null>(null);

  if (!parsed.success) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-destructive-text">
          {ru
            ? "Некорректный запрос секретов. Отмени его и попроси агента повторить запрос."
            : "This secret request is invalid. Cancel it and ask the agent to try again."}
        </p>
        <Button
          variant="outline"
          onClick={() => void cancel().catch(() => undefined)}
        >
          {ru ? "Отмена" : "Cancel"}
        </Button>
      </div>
    );
  }
  const payload = parsed.data;
  const submitValues = async (form: HTMLFormElement) => {
    if (busy) return;
    for (const { name } of payload.fields) {
      const field = form.elements.namedItem(name);
      const validated = secretRequestResponseSchema.safeParse({
        values: { [name]: values[name] },
      });
      if (!validated.success) {
        setFormError({ name, reason: "invalid" });
        if (field instanceof HTMLInputElement) field.focus();
        return;
      }
      try {
        reconcileDotenv("", validated.data.values);
      } catch {
        setFormError({ name, reason: "dotenv" });
        if (field instanceof HTMLInputElement) field.focus();
        return;
      }
    }
    setFormError(null);
    setPendingAction("submit");
    try {
      await submit({ values });
    } catch {
      setPendingAction(null);
    }
  };
  const cancelRequest = async () => {
    setPendingAction("cancel");
    try {
      await cancel();
    } catch {
      setPendingAction(null);
    }
  };

  return (
    <form
      className="@container/secrets space-y-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submitValues(event.currentTarget);
      }}
    >
      <div className="space-y-2">
        {payload.purpose ? (
          <p className="wrap-anywhere text-pretty text-sm leading-relaxed text-foreground">
            {payload.purpose}
          </p>
        ) : null}
        <p className="min-w-0 text-xs text-muted-foreground">
          {ru
            ? "Секреты сохранятся в файле"
            : "Secrets will be written directly to"}{" "}
          <code className="break-all rounded bg-surface-raised px-1.5 py-0.5 font-mono text-foreground">
            {payload.destination.path}
          </code>
        </p>
      </div>

      <div className="space-y-3.5">
        {payload.fields.map((field) => {
          const inputId = `secret-${interaction.id}-${field.name}`;
          const isRevealed = revealed[field.name] === true;
          const error =
            formError?.name === field.name ? formError.reason : null;
          const descriptionId = field.description
            ? `${inputId}-description`
            : undefined;
          const errorId = `${inputId}-error`;
          return (
            <div key={field.name} className="min-w-0 space-y-1.5">
              <div className="space-y-0.5">
                <Label
                  htmlFor={inputId}
                  className="wrap-anywhere font-mono text-xs font-semibold text-foreground"
                  translate="no"
                >
                  {field.name}
                </Label>
                {field.description ? (
                  <p
                    id={descriptionId}
                    className="wrap-anywhere text-xs leading-normal text-muted-foreground"
                  >
                    {field.description}
                  </p>
                ) : null}
              </div>
              <div className="relative">
                <Input
                  id={inputId}
                  name={field.name}
                  type={isRevealed ? "text" : "password"}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : descriptionId}
                  value={
                    Object.hasOwn(values, field.name) ? values[field.name] : ""
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    if (error) setFormError(null);
                    setValues((current) => ({
                      ...current,
                      [field.name]: value,
                    }));
                  }}
                  disabled={busy}
                  className="scroll-mb-28 bg-card pr-11 font-mono aria-invalid:border-destructive"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="absolute right-1 top-1/2 size-7 -translate-y-1/2 text-muted-foreground"
                  aria-label={
                    isRevealed
                      ? ru
                        ? `Скрыть ${field.name}`
                        : `Hide ${field.name}`
                      : ru
                        ? `Показать ${field.name}`
                        : `Show ${field.name}`
                  }
                  aria-pressed={isRevealed}
                  onClick={() =>
                    setRevealed((current) => ({
                      ...current,
                      [field.name]: !isRevealed,
                    }))
                  }
                  disabled={busy}
                >
                  <HugeiconsIcon
                    icon={isRevealed ? ViewOffSlashIcon : ViewIcon}
                    className="size-4"
                    aria-hidden="true"
                  />
                </Button>
              </div>
              {error ? (
                <p
                  id={errorId}
                  role="alert"
                  className="wrap-anywhere rounded-md bg-surface-destructive px-2 py-1 text-xs text-destructive-text"
                >
                  {error === "invalid"
                    ? ru
                      ? "Введи непустое значение в одну строку без нулевого символа. Максимум 16 384 символа."
                      : "Enter a non-empty single line without a null character. Use up to 16,384 characters."
                    : ru
                      ? "Это значение нельзя записать в .env без изменений. Укажи другое значение или отмени запрос."
                      : "This value cannot be saved unchanged in .env. Enter a different value or cancel the request."}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="sticky -bottom-3 z-10 -mx-3 -mb-3 flex flex-col-reverse gap-2 border-t border-border/70 bg-surface-recessed-solid px-3 pb-3 pt-4 @min-[24rem]/secrets:flex-row @min-[24rem]/secrets:items-center @min-[24rem]/secrets:justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full @min-[24rem]/secrets:w-auto"
          disabled={busy}
          onClick={() => void cancelRequest()}
        >
          {ru ? "Отмена" : "Cancel"}
        </Button>
        <Button
          type="submit"
          size="sm"
          className="w-full @min-[24rem]/secrets:w-auto"
          disabled={busy}
        >
          {pendingAction === "submit" ? (
            <HugeiconsIcon
              icon={Loading03Icon}
              className="size-3 motion-safe:animate-spin"
              aria-hidden="true"
            />
          ) : null}
          {ru ? "Добавить секреты" : "Add secrets"}
        </Button>
      </div>
    </form>
  );
}

export default definePluginApp((app) => {
  app.slots.pendingInteraction({
    id: SECRET_REQUEST_RENDERER_ID,
    component: SecretRequestInteraction,
  });
});
