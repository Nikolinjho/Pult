import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  getProjectPathValidationMessage,
  normalizeProjectPathInput,
  type ProjectSource,
} from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { Icon } from "@pult/shared-ui/icon";
import { Input } from "@pult/shared-ui/input";
import { RadioGroup, RadioGroupItem } from "@pult/shared-ui/radio-group";
import { useLanguage } from "@/lib/i18n";
import { LazyRemotePathBrowser } from "@/components/dialogs/LazyRemotePathBrowser";
import { useAddProjectSource } from "@/hooks/mutations/project-mutations";
import {
  isHostPathMissing,
  useHostPathExistence,
} from "@/hooks/queries/host-path-queries";
import { useHostCloneDefaultPath } from "@/hooks/queries/host-queries";
import { PultHttpError } from "@pult/sdk/browser";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

export interface ProjectMachineSetupDialogTarget {
  projectId: string;
  projectName: string;
  gitRemoteUrl: string | null;
  hostId: string;
  hostName: string;
}

export interface ProjectMachineSetupCompletion {
  hostId: string;
  source: ProjectSource;
}

interface ProjectMachineSetupDialogProps {
  target: ProjectMachineSetupDialogTarget | null;
  onOpenChange: (open: boolean) => void;
  onComplete: (completion: ProjectMachineSetupCompletion) => void;
}

export function ProjectMachineSetupDialog({
  target,
  onOpenChange,
  onComplete,
}: ProjectMachineSetupDialogProps) {
  const addSource = useAddProjectSource();
  const targetKey = target ? `${target.projectId}:${target.hostId}` : null;
  const resetAddSource = addSource.reset;
  useEffect(() => {
    resetAddSource();
  }, [resetAddSource, targetKey]);
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open && addSource.isPending) return;
        onOpenChange(open);
      }}
    >
      <DialogContent>
        {target ? (
          <ProjectMachineSetupDialogContent
            key={targetKey}
            target={target}
            addSource={addSource}
            onOpenChange={onOpenChange}
            onComplete={onComplete}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

type SetupOption = "clone" | "folder";

interface ProjectMachineSetupDialogContentProps {
  target: ProjectMachineSetupDialogTarget;
  addSource: ReturnType<typeof useAddProjectSource>;
  onOpenChange: (open: boolean) => void;
  onComplete: (completion: ProjectMachineSetupCompletion) => void;
}

function ProjectMachineSetupDialogContent({
  target,
  addSource,
  onOpenChange,
  onComplete,
}: ProjectMachineSetupDialogContentProps) {
  const ru = useLanguage() === "ru";
  const methodId = useId();
  const remote = target.gitRemoteUrl;
  const hasRemote = remote !== null;
  const [option, setOption] = useState<SetupOption>(
    hasRemote ? "clone" : "folder",
  );
  const [customClonePath, setCustomClonePath] = useState<string | null>(null);
  const [isEditingClonePath, setIsEditingClonePath] = useState(false);
  const [clonePathDraft, setClonePathDraft] = useState("");
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [validationMessage, setValidationMessage] = useState<string | null>(
    null,
  );

  const defaultClonePathQuery = useHostCloneDefaultPath(
    target.hostId,
    target.projectId,
    { enabled: hasRemote },
  );
  const clonePath = customClonePath ?? defaultClonePathQuery.data ?? null;

  const folderExistence = useHostPathExistence(
    option === "folder" ? target.hostId : null,
    folderPath !== null ? [folderPath] : [],
  );

  const pending = addSource.isPending;

  const selectOption = (nextOption: SetupOption) => {
    if (pending || option === nextOption) return;
    setOption(nextOption);
    setValidationMessage(null);
    setIsEditingClonePath(false);
    addSource.reset();
  };

  const commitClonePathEdit = () => {
    setIsEditingClonePath(false);
    const normalized = normalizeProjectPathInput(clonePathDraft);
    if (!normalized) return;
    setCustomClonePath(normalized);
    setValidationMessage(null);
    addSource.reset();
  };

  const submit = (request: Parameters<typeof addSource.mutate>[0]) => {
    addSource.mutate(request, {
      onSuccess: (source) => {
        onComplete({ hostId: target.hostId, source });
      },
    });
  };

  const destination = isEditingClonePath
    ? normalizeProjectPathInput(clonePathDraft)
    : customClonePath;
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setValidationMessage(null);

    if (option === "clone") {
      if (destination !== null) {
        const pathValidationMessage =
          getProjectPathValidationMessage(destination);
        if (pathValidationMessage) {
          setValidationMessage(pathValidationMessage);
          return;
        }
      }
      submit({
        projectId: target.projectId,
        request: {
          type: "clone",
          hostId: target.hostId,
          ...(destination !== null ? { targetPath: destination } : {}),
        },
      });
      return;
    }

    if (folderPath === null) {
      setValidationMessage(ru ? "Выбери папку." : "Choose a folder.");
      return;
    }
    if (isHostPathMissing(folderExistence, folderPath)) {
      setValidationMessage(
        ru
          ? `На ${target.hostName} больше нет этой папки.`
          : `That folder no longer exists on ${target.hostName}.`,
      );
      return;
    }
    submit({
      projectId: target.projectId,
      request: { type: "local_path", hostId: target.hostId, path: folderPath },
    });
  };

  const errorMessage = addSource.isError
    ? getMutationErrorMessage({
        error: addSource.error,
        fallbackMessage: ru
          ? `Не удалось настроить ${target.projectName} на ${target.hostName}.`
          : `Couldn't set up ${target.projectName} on ${target.hostName}.`,
      })
    : null;
  const isTargetNotEmptyError =
    addSource.error instanceof PultHttpError &&
    addSource.error.code === "target_not_empty";

  const submitDisabled =
    pending ||
    (option === "clone" ? !(destination ?? clonePath) : folderPath === null);

  const cloneDestination: ReactNode = isEditingClonePath ? (
    <div className="flex items-center gap-1">
      <Input
        aria-label={ru ? "Папка для клонирования" : "Clone destination"}
        className="h-7 min-w-0 flex-1 text-xs max-md:pointer-coarse:text-base"
        value={clonePathDraft}
        disabled={pending}
        autoFocus
        placeholder={defaultClonePathQuery.data ?? "/path/to/checkout"}
        onChange={(event) => setClonePathDraft(event.target.value)}
        onKeyDown={(event) => {
          if (isNonImeKey(event, "Enter")) {
            event.preventDefault();
            commitClonePathEdit();
          } else if (isNonImeKey(event, "Escape")) {
            event.preventDefault();
            setIsEditingClonePath(false);
          }
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 shrink-0"
        aria-label={ru ? "Выбрать эту папку" : "Use this destination"}
        disabled={pending}
        onClick={commitClonePathEdit}
      >
        <Icon name="Check" />
      </Button>
    </div>
  ) : (
    <p className="break-all text-xs text-muted-foreground">
      {ru ? "В папку" : "into"}{" "}
      <span className="text-foreground">{clonePath ?? "…"}</span>{" "}
      <button
        type="button"
        className="min-h-6 text-primary hover:underline focus-visible:underline disabled:opacity-50"
        disabled={pending}
        onClick={() => {
          setClonePathDraft(clonePath ?? "");
          setIsEditingClonePath(true);
        }}
      >
        {ru ? "Изменить" : "change"}
      </button>
    </p>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle className="wrap-anywhere">
          {ru
            ? `Настройка ${target.projectName} на ${target.hostName}`
            : `Set up ${target.projectName} on ${target.hostName}`}
        </DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {hasRemote
            ? ru
              ? `На ${target.hostName} пока нет проекта. Выбери способ подключения.`
              : `${target.hostName} doesn't have this project yet. Pick how to get it there — this happens once.`
            : ru
              ? `Выбери папку проекта на ${target.hostName}.`
              : `${target.hostName} doesn't have this project yet. Point at the project folder on ${target.hostName} — this happens once.`}
        </DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={handleSubmit}>
        {hasRemote ? (
          <RadioGroup
            value={option}
            onValueChange={(next) => {
              if (next === "clone" || next === "folder") selectOption(next);
            }}
            disabled={pending}
            aria-label={ru ? "Способ подключения" : "Setup method"}
            className="min-w-0 grid-cols-1 gap-3"
          >
            <SetupOption
              id={`${methodId}-clone`}
              value="clone"
              title={
                ru
                  ? "Клонировать из удалённого репозитория"
                  : "Clone from the project remote"
              }
              detail={remote}
            />
            {option === "clone" ? (
              <div className="min-w-0 pl-7">{cloneDestination}</div>
            ) : null}
            <SetupOption
              id={`${methodId}-folder`}
              value="folder"
              title={
                ru
                  ? `Выбрать папку на ${target.hostName}`
                  : `Use an existing folder on ${target.hostName}`
              }
              detail={
                ru
                  ? "Укажи папку с локальной копией проекта."
                  : `Browse ${target.hostName}'s files and point at a checkout you already have.`
              }
            />
          </RadioGroup>
        ) : null}
        {option === "folder" ? (
          <LazyRemotePathBrowser
            hostId={target.hostId}
            allowCreateFolder={false}
            onDirectoryChange={(directory) => {
              setFolderPath(directory);
              setValidationMessage(null);
            }}
            disabled={pending}
          />
        ) : null}
        {pending && option === "clone" ? (
          <p
            role="status"
            className="flex items-center gap-2 wrap-anywhere text-sm text-muted-foreground"
          >
            <Icon
              name="Spinner"
              className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
            />
            {ru
              ? `Клонируем проект на ${target.hostName}… Это может занять время.`
              : `Cloning onto ${target.hostName}… This can take a while.`}
          </p>
        ) : null}
        {validationMessage ? (
          <p
            role="alert"
            className="wrap-anywhere text-sm text-destructive-text"
          >
            {validationMessage}
          </p>
        ) : null}
        {errorMessage ? (
          <div className="space-y-1">
            <p
              role="alert"
              className="whitespace-pre-wrap wrap-anywhere text-sm text-destructive-text"
            >
              {errorMessage}
            </p>
            {isTargetNotEmptyError ? (
              <p className="text-sm text-muted-foreground">
                {ru
                  ? "Выбери другую папку для клонирования или подключи локальную копию проекта."
                  : "Pick a different destination, or use the existing-folder option to point at what's already there."}
              </p>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {ru ? "Отмена" : "Cancel"}
          </Button>
          <Button type="submit" disabled={submitDisabled}>
            {option === "clone"
              ? ru
                ? "Клонировать"
                : "Clone & continue"
              : ru
                ? "Подключить папку"
                : "Use folder & continue"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

function SetupOption({
  id,
  value,
  title,
  detail,
}: {
  id: string;
  value: SetupOption;
  title: string;
  detail: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-w-0 cursor-pointer items-start gap-3"
    >
      <RadioGroupItem
        id={id}
        value={value}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-detail`}
        className="mt-0.5 shrink-0"
      />
      <span className="min-w-0 wrap-anywhere">
        <span id={`${id}-title`} className="block text-sm font-medium">
          {title}
        </span>
        <span
          id={`${id}-detail`}
          className="block text-xs text-muted-foreground"
        >
          {detail}
        </span>
      </span>
    </label>
  );
}
