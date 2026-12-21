import { Component, type ErrorInfo, type ReactNode } from "react";

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  override state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[pult] the app crashed", error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    return (
      <div className="flex h-dvh w-full flex-col overflow-y-auto bg-background p-4 sm:p-6 text-foreground">
        <div className="m-auto w-full max-w-md shrink-0 rounded-lg border border-border bg-card p-4 sm:p-6">
          <h1 className="text-base font-medium">
            Pult hit an error and stopped
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            A reload is safe. Your threads live on the server and an unsent
            draft is kept locally. If this repeats, open the browser console and
            send us the message below.
          </p>
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-muted-foreground">
              Error details
            </summary>
            <pre className="mt-2 max-h-48 overflow-auto overscroll-contain whitespace-pre-wrap wrap-anywhere rounded-md bg-surface-recessed p-3 text-xs">
              {error.stack ?? error.message}
            </pre>
          </details>
          <button
            type="button"
            className="mt-4 w-full cursor-pointer rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground"
            onClick={() => window.location.reload()}
          >
            Reload Pult
          </button>
        </div>
      </div>
    );
  }
}
