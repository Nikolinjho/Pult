import { useCallback, useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_useCodeTheme,
  experimental_useUiPreference,
  useRpc,
  type PluginFileOpenerProps,
} from "@pult/plugin-sdk/app";
import type * as MonacoNs from "monaco-editor";
import { Icon } from "@/components/ui/icon";
import type { rpcContract } from "./server.js";
import { CLAIMED_EXTENSIONS, languageForPath } from "./lib/languages.js";
import {
  loadMonaco,
  overflowWidgetsNode,
  setOverflowWidgetsTheme,
} from "./lib/monaco-loader.js";
import { applyCodeTheme, editorBackground } from "./lib/monaco-theme.js";
import { cn } from "@/lib/utils";
import { FileToolbar, type SaveIndicator } from "./components/FileToolbar.js";
import { FileTreePanel } from "./components/FileTreePanel.js";
import type { FlatEntry } from "./lib/file-tree.js";
import {
  EDITOR_COMMANDS,
  forgetEditor,
  isCommandAvailable,
  markEditorActive,
  runEditorCommand,
} from "./lib/editor-commands.js";

type SaveState =
  | { kind: "clean" }
  | {
      kind: "reloaded";
      discardedContent: string;
      discardedSha256: string | null;
    }
  | { kind: "dirty" }
  | { kind: "saving" }
  | { kind: "error"; message: string }
  | { kind: "reloadError"; message: string; dirty: boolean }
  | { kind: "conflict"; currentSha256: string | null };

function hasUnsavedChanges(state: SaveState) {
  if (state.kind === "reloadError") return state.dirty;
  return state.kind !== "clean" && state.kind !== "reloaded";
}

function revealLineRange(
  editor: MonacoNs.editor.IStandaloneCodeEditor,
  lineRange: PluginFileOpenerProps["experimental_lineRange"],
) {
  const model = editor.getModel();
  if (lineRange == null || model === null) return;
  const startLineNumber = Math.min(
    lineRange.startLineNumber,
    model.getLineCount(),
  );
  const endLineNumber = Math.min(lineRange.endLineNumber, model.getLineCount());
  const selection = {
    startLineNumber,
    startColumn: 1,
    endLineNumber,
    endColumn: model.getLineMaxColumn(endLineNumber),
  };
  editor.setSelection(selection);
  editor.revealRangeInCenter(selection);
}

function MonacoFileOpener({
  path,
  source,
  Original,
  experimental_lineRange,
}: PluginFileOpenerProps) {
  const rpc = useRpc<typeof rpcContract>();
  const codeTheme = experimental_useCodeTheme();
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const [openAttempt, setOpenAttempt] = useState(0);
  const [treeAttempt, setTreeAttempt] = useState(0);
  const codeThemeRef = useRef(codeTheme);
  codeThemeRef.current = codeTheme;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const conflictNoticeRef = useRef<HTMLDivElement | null>(null);
  const monacoRef = useRef<typeof MonacoNs | null>(null);
  const editorRef = useRef<MonacoNs.editor.IStandaloneCodeEditor | null>(null);

  const navigationRef = useRef({ path, lineRange: experimental_lineRange });

  const [activePath, setActivePath] = useState(path);
  useEffect(() => setActivePath(path), [path]);

  const sha256Ref = useRef<string | null>(null);
  const saveStateRef = useRef<SaveState>({ kind: "clean" });

  const [saveState, setSaveStateValue] = useState<SaveState>({ kind: "clean" });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState(false);
  const refreshingRef = useRef(false);
  const [isFilesOpen, setIsFilesOpen] = useState(false);
  const [pendingOpen, setPendingOpen] = useState<string | null>(null);
  const [tree, setTree] = useState<{
    entries: readonly FlatEntry[];
    root: string;
    truncated: boolean;
    isLoading: boolean;
    error: string | null;
  }>({
    entries: [],
    root: "",
    truncated: false,
    isLoading: false,
    error: null,
  });
  const [status, setStatus] = useState<
    | { kind: "loading" }
    | { kind: "ready" }
    | { kind: "delegate"; reason: string }
    | { kind: "error"; message: string }
  >({ kind: "loading" });

  const setSaveState = useCallback((next: SaveState) => {
    saveStateRef.current = next;
    setSaveStateValue(next);
  }, []);

  const writeEditorContent = useCallback(
    async (expectedSha256: string | null) => {
      const editor = editorRef.current;
      if (
        !editor ||
        refreshingRef.current ||
        saveStateRef.current.kind === "saving"
      )
        return;
      const content = editor.getValue();
      setPendingDiscard(false);
      setPendingOpen(null);
      setSaveState({ kind: "saving" });
      try {
        const result = await rpc.call("write", {
          path: activePath,
          source,
          content,
          expectedSha256,
        });
        if (editorRef.current !== editor) return;
        if (result.outcome === "conflict") {
          setSaveState({
            kind: "conflict",
            currentSha256: result.currentSha256,
          });
          return;
        }
        sha256Ref.current = result.sha256;
        setSaveState({
          kind: editor.getValue() === content ? "clean" : "dirty",
        });
      } catch (error) {
        if (editorRef.current !== editor) return;
        setSaveState({
          kind: "error",
          message: error instanceof Error ? error.message : "Save failed",
        });
      }
    },
    [activePath, rpc, setSaveState, source],
  );

  const save = useCallback(async () => {
    if (saveStateRef.current.kind === "saving") return;
    if (saveStateRef.current.kind === "conflict") {
      conflictNoticeRef.current?.focus();
      return;
    }
    await writeEditorContent(sha256Ref.current);
  }, [writeEditorContent]);

  const saveRef = useRef(save);
  saveRef.current = save;

  const reloadFromDisk = useCallback(async () => {
    const editor = editorRef.current;
    if (
      !editor ||
      refreshingRef.current ||
      saveStateRef.current.kind === "saving"
    )
      return;
    const before = editor.getValue();
    refreshingRef.current = true;
    setIsRefreshing(true);
    try {
      const file = await rpc.call("read", { path: activePath, source });
      if (editorRef.current !== editor) return;
      if (file.kind !== "text") throw new Error(file.reason);
      if (editor.getValue() !== before) {
        setPendingDiscard(true);
        return;
      }
      const discardedContent =
        saveStateRef.current.kind === "conflict" ? editor.getValue() : null;
      const discardedSha256 = sha256Ref.current;
      sha256Ref.current = file.sha256;
      editor.setValue(file.content);
      setSaveState(
        discardedContent === null
          ? { kind: "clean" }
          : { kind: "reloaded", discardedContent, discardedSha256 },
      );
    } catch (error) {
      if (editorRef.current !== editor) return;
      setSaveState({
        kind: "reloadError",
        dirty: hasUnsavedChanges(saveStateRef.current),
        message: error instanceof Error ? error.message : "Reload failed",
      });
    } finally {
      if (editorRef.current === editor) {
        refreshingRef.current = false;
        setIsRefreshing(false);
      }
    }
  }, [activePath, rpc, setSaveState, source]);

  const undoReload = useCallback(() => {
    const current = saveStateRef.current;
    const editor = editorRef.current;
    if (current.kind !== "reloaded" || !editor) return;
    const currentSha256 = sha256Ref.current;
    sha256Ref.current = current.discardedSha256;
    editor.setValue(current.discardedContent);
    setSaveState({ kind: "conflict", currentSha256 });
    editor.focus();
  }, [setSaveState]);

  useEffect(() => {
    if (pendingOpen || pendingDiscard || saveState.kind === "reloaded")
      conflictNoticeRef.current?.focus();
  }, [pendingOpen, pendingDiscard, saveState.kind]);

  const loadedTreeSource = useRef<typeof source | null>(null);
  useEffect(() => {
    if (!isFilesOpen || loadedTreeSource.current === source) return;
    loadedTreeSource.current = null;
    let cancelled = false;
    setTree((current) => ({ ...current, isLoading: true, error: null }));
    void rpc
      .call("tree", { source })
      .then((result) => {
        if (cancelled) return;
        loadedTreeSource.current = source;
        setTree({
          entries: result.entries,
          root: result.root,
          truncated: result.truncated,
          isLoading: false,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setTree({
          entries: [],
          root: "",
          truncated: false,
          isLoading: false,
          error:
            error instanceof Error ? error.message : "Could not list files",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [isFilesOpen, rpc, source, treeAttempt]);

  const openFromTree = useCallback(
    (next: string) => {
      if (next === activePath) return;
      setPendingDiscard(false);
      if (hasUnsavedChanges(saveStateRef.current)) {
        setPendingOpen(next);
        return;
      }
      setActivePath(next);
    },
    [activePath],
  );

  const requestRefresh = useCallback(() => {
    if (status.kind === "error") {
      setOpenAttempt((attempt) => attempt + 1);
      return;
    }
    setPendingOpen(null);
    if (hasUnsavedChanges(saveStateRef.current)) {
      setPendingDiscard(true);
      return;
    }
    void reloadFromDisk();
  }, [reloadFromDisk, status.kind]);

  const overwrite = useCallback(async () => {
    const current = saveStateRef.current;
    if (current.kind !== "conflict") return;
    await writeEditorContent(current.currentSha256);
  }, [writeEditorContent]);

  useEffect(() => {
    let disposed = false;
    setStatus({ kind: "loading" });
    refreshingRef.current = false;
    setIsRefreshing(false);
    setPendingOpen(null);
    setPendingDiscard(false);
    setSaveState({ kind: "clean" });

    void (async () => {
      try {
        const [{ baseUrl }, file] = await Promise.all([
          rpc.call("assets"),
          rpc.call("read", { path: activePath, source }),
        ]);
        if (disposed) return;
        if (file.kind === "unsupported") {
          if (activePath === navigationRef.current.path) {
            setStatus({ kind: "delegate", reason: file.reason });
          } else {
            setStatus({ kind: "error", message: file.reason });
          }
          return;
        }

        const monaco = await loadMonaco(baseUrl);
        if (disposed) return;
        const container = containerRef.current;
        if (!container) return;
        monacoRef.current = monaco;

        sha256Ref.current = file.sha256;
        const applied = applyCodeTheme(monaco, codeThemeRef.current);
        setOverflowWidgetsTheme(applied.base);
        const editor = monaco.editor.create(container, {
          value: file.content,
          language: languageForPath(activePath),
          automaticLayout: true,
          lineNumbers: "on",
          theme: applied.name,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontSize: 12,
          lineHeight: 20,
          fontFamily:
            getComputedStyle(document.documentElement).getPropertyValue(
              "--font-mono",
            ) || undefined,
          fixedOverflowWidgets: true,
          overflowWidgetsDomNode: overflowWidgetsNode(),
        });
        editorRef.current = editor;
        if (activePath === navigationRef.current.path) {
          revealLineRange(editor, navigationRef.current.lineRange);
        }
        const active = {
          editor,
          absolutePath: file.absolutePath,
          relativePath: file.relativePath,
        };
        markEditorActive(active);
        editor.onDidFocusEditorWidget(() => markEditorActive(active));
        setStatus({ kind: "ready" });

        editor.onDidChangeModelContent(() => {
          if (
            saveStateRef.current.kind === "clean" ||
            saveStateRef.current.kind === "reloaded" ||
            saveStateRef.current.kind === "reloadError"
          ) {
            setSaveState({ kind: "dirty" });
          }
        });
        editor.addCommand(
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
          () => void saveRef.current(),
        );
      } catch (error) {
        if (disposed) return;
        setStatus({
          kind: "error",
          message:
            error instanceof Error ? error.message : "Could not open this file",
        });
      }
    })();

    return () => {
      disposed = true;
      if (editorRef.current) forgetEditor(editorRef.current);
      editorRef.current?.getModel()?.dispose();
      editorRef.current?.dispose();
      editorRef.current = null;
    };
  }, [activePath, openAttempt, rpc, setSaveState, source]);

  useEffect(() => {
    navigationRef.current = { path, lineRange: experimental_lineRange };
    const editor = editorRef.current;
    if (editor !== null && activePath === path) {
      revealLineRange(editor, experimental_lineRange);
    }
  }, [activePath, path, experimental_lineRange]);

  useEffect(() => {
    const monaco = monacoRef.current;
    if (monaco === null) return;
    const applied = applyCodeTheme(monaco, codeTheme);
    editorRef.current?.updateOptions({ theme: applied.name });
    setOverflowWidgetsTheme(applied.base);
  }, [codeTheme, status]);

  if (status.kind === "delegate") return <Original />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {isFilesOpen ? (
        <FileTreePanel
          ru={ru}
          onRetry={() => setTreeAttempt((attempt) => attempt + 1)}
          activePath={activePath}
          background={editorBackground(codeTheme.theme)}
          entries={tree.entries}
          error={tree.error}
          isLoading={tree.isLoading}
          root={tree.root}
          onClose={() => setIsFilesOpen(false)}
          onOpenFile={openFromTree}
          truncated={tree.truncated}
        />
      ) : null}
      <FileToolbar
        ru={ru}
        path={activePath}
        indicator={indicatorFor(saveState, status)}
        saveConflict={saveState.kind === "conflict"}
        saveDisabled={
          status.kind !== "ready" || isRefreshing || saveState.kind === "saving"
        }
        onSave={() => void save()}
        isRefreshing={isRefreshing || status.kind === "loading"}
        onRefresh={requestRefresh}
        isFilesOpen={isFilesOpen}
        onToggleFiles={() => setIsFilesOpen((open) => !open)}
      />
      <Notice
        ru={ru}
        onRetry={requestRefresh}
        conflictNoticeRef={conflictNoticeRef}
        isRefreshing={isRefreshing}
        onDiscardCancel={() => setPendingDiscard(false)}
        onDiscardConfirm={() => {
          setPendingDiscard(false);
          void reloadFromDisk();
        }}
        onOpenCancel={() => setPendingOpen(null)}
        onOpenConfirm={() => {
          const next = pendingOpen;
          setPendingOpen(null);
          if (next !== null) setActivePath(next);
        }}
        onOverwrite={() => void overwrite()}
        onReload={() => void reloadFromDisk()}
        onUndoReload={undoReload}
        pendingDiscard={pendingDiscard}
        pendingOpen={pendingOpen}
        saveState={saveState}
        status={status}
      />
      <div ref={containerRef} className="min-h-0 flex-1" />
    </div>
  );
}

function indicatorFor(
  saveState: SaveState,
  status: { kind: string },
): SaveIndicator {
  if (status.kind !== "ready") return "clean";
  switch (saveState.kind) {
    case "saving":
      return "saving";
    case "dirty":
      return "dirty";
    case "reloadError":
      return saveState.dirty ? "dirty" : "clean";
    case "error":
    case "conflict":
      return "error";
    default:
      return "clean";
  }
}

function Notice({
  ru,
  onRetry,
  conflictNoticeRef,
  isRefreshing,
  onDiscardCancel,
  onDiscardConfirm,
  onOpenCancel,
  onOpenConfirm,
  onOverwrite,
  onReload,
  onUndoReload,
  pendingDiscard,
  pendingOpen,
  saveState,
  status,
}: {
  ru: boolean;
  onRetry: () => void;
  conflictNoticeRef: React.RefObject<HTMLDivElement | null>;
  isRefreshing: boolean;
  onDiscardCancel: () => void;
  onDiscardConfirm: () => void;
  onOpenCancel: () => void;
  onOpenConfirm: () => void;
  onOverwrite: () => void;
  onReload: () => void;
  onUndoReload: () => void;
  pendingDiscard: boolean;
  pendingOpen: string | null;
  saveState: SaveState;
  status: { kind: string; message?: string };
}) {
  if (status.kind === "error") {
    return (
      <NoticeRow tone="error">
        <span>{ru ? "Не удалось открыть файл." : "Could not open file."}</span>
        <span>{status.message}</span>
        <NoticeAction onClick={onRetry}>
          {ru ? "Повторить" : "Retry"}
        </NoticeAction>
      </NoticeRow>
    );
  }
  if (pendingOpen !== null || pendingDiscard) {
    const label =
      pendingOpen !== null
        ? ru
          ? `Открыть ${pendingOpen} и потерять несохранённые изменения?`
          : `Open ${pendingOpen} and discard your unsaved changes?`
        : ru
          ? "Загрузить файл с диска и потерять несохранённые изменения?"
          : "Reload from disk and discard your unsaved changes?";
    return (
      <NoticeRow tone="neutral" focusRef={conflictNoticeRef} label={label}>
        <span>{label}</span>
        <NoticeAction
          disabled={isRefreshing || saveState.kind === "saving"}
          onClick={pendingOpen !== null ? onOpenConfirm : onDiscardConfirm}
        >
          {pendingOpen !== null
            ? ru
              ? "Открыть без сохранения"
              : "Discard and open"
            : ru
              ? "Сбросить изменения"
              : "Discard"}
        </NoticeAction>
        <NoticeAction
          onClick={pendingOpen !== null ? onOpenCancel : onDiscardCancel}
        >
          {ru ? "Отмена" : "Cancel"}
        </NoticeAction>
      </NoticeRow>
    );
  }
  if (saveState.kind === "conflict") {
    const conflict = ru
      ? "Файл изменился на диске. Правки не сохранены."
      : "File changed on disk, edits not saved.";
    return (
      <NoticeRow
        tone="warning"
        compact
        focusRef={conflictNoticeRef}
        label={conflict}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2">
          <div className="flex min-w-0 max-w-full items-start gap-2">
            <Icon
              name="AlertTriangle"
              className="mt-1 size-4 shrink-0 text-warning-text"
              aria-hidden
            />
            <span className="min-w-0 text-left leading-6">{conflict}</span>
          </div>
          <div className="ml-auto flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1">
            <NoticeAction
              disabled={isRefreshing}
              onClick={onReload}
              title={
                ru
                  ? "Отменить правки и загрузить файл с диска"
                  : "Discard your edits and load the latest saved file"
              }
            >
              {ru ? "Оставить версию с диска" : "Keep disk version"}
            </NoticeAction>
            <NoticeAction
              disabled={isRefreshing}
              onClick={onOverwrite}
              title={
                ru
                  ? "Заменить файл на диске своей версией"
                  : "Replace the saved file with your edits"
              }
            >
              {ru ? "Сохранить мои правки" : "Save my edits"}
            </NoticeAction>
          </div>
        </div>
      </NoticeRow>
    );
  }
  if (saveState.kind === "reloadError") {
    return (
      <NoticeRow tone="error">
        <span>
          {ru
            ? "Не удалось загрузить файл с диска."
            : "Could not reload from disk."}
        </span>
        <span>{saveState.message}</span>
        <NoticeAction disabled={isRefreshing} onClick={onRetry}>
          {ru ? "Повторить" : "Retry"}
        </NoticeAction>
      </NoticeRow>
    );
  }
  if (saveState.kind === "error") {
    return (
      <NoticeRow tone="error">
        <span>{saveState.message}</span>
        <span>
          {ru
            ? "Правки остались в редакторе. Повтори действие."
            : "Your edits are still in the editor. Try again."}
        </span>
      </NoticeRow>
    );
  }
  if (saveState.kind === "reloaded") {
    return (
      <NoticeRow
        tone="neutral"
        compact
        focusRef={conflictNoticeRef}
        label={ru ? "Загружена версия с диска." : "Disk version loaded."}
      >
        <div className="flex min-w-0 flex-1 items-center justify-between gap-6 @min-[32rem]/file-conflict:justify-start">
          <span>
            {ru ? "Загружена версия с диска." : "Disk version loaded."}
          </span>
          <NoticeAction disabled={isRefreshing} onClick={onUndoReload}>
            {ru ? "Отменить" : "Undo"}
          </NoticeAction>
        </div>
      </NoticeRow>
    );
  }
  return null;
}

function NoticeRow({
  children,
  tone,
  compact = false,
  focusRef,
  label,
}: {
  children: React.ReactNode;
  tone: "error" | "warning" | "neutral";
  compact?: boolean;
  focusRef?: React.Ref<HTMLDivElement>;
  label?: string;
}) {
  return (
    <div
      ref={focusRef}
      role={tone === "error" ? "alert" : "status"}
      aria-label={label}
      tabIndex={focusRef ? 0 : undefined}
      className={cn(
        "flex shrink-0 flex-wrap items-center gap-2 px-4 text-xs [overflow-wrap:anywhere] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
        compact
          ? "@container/file-conflict py-0.5 [&_button]:min-h-6"
          : "py-1.5",
        tone === "error"
          ? "bg-destructive/10 text-destructive-text"
          : tone === "warning"
            ? "bg-warning/10 text-foreground"
            : "bg-surface-recessed text-foreground",
      )}
    >
      {children}
    </div>
  );
}

function NoticeAction({
  children,
  disabled,
  onClick,
  title,
}: {
  children: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={title}
      className="cursor-pointer rounded-sm font-medium underline underline-offset-2 hover:opacity-80 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export default definePluginApp((app) => {
  app.slots.fileOpener({
    id: "monaco",
    title: "File Editor",
    extensions: CLAIMED_EXTENSIONS,
    component: MonacoFileOpener,
  });

  for (const command of EDITOR_COMMANDS) {
    app.commands.register({
      id: command.id,
      title: command.title,
      isAvailable: () => isCommandAvailable(command),
      run: () => runEditorCommand(command),
    });
  }
});
