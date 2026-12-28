export interface DesktopWindowRequests {
  openNewWindow(): void;
  release(): void;
}

export function registerDesktopWindowRequests(args: {
  appEvents: {
    on(event: "activate" | "second-instance", listener: () => void): unknown;
  };
  createWindow(): void;
  focusFirstWindow(): boolean;
  hasOpenWindows(): boolean;
}): DesktopWindowRequests {
  let held: Array<() => void> | null = [];

  function request(action: () => void): void {
    if (held === null) action();
    else held.push(action);
  }

  args.appEvents.on("second-instance", () => {
    request(() => {
      if (!args.focusFirstWindow()) args.createWindow();
    });
  });
  args.appEvents.on("activate", () => {
    request(() => {
      if (!args.hasOpenWindows()) args.createWindow();
    });
  });

  return {
    openNewWindow() {
      request(args.createWindow);
    },
    release() {
      const actions = held ?? [];
      held = null;
      for (const action of actions) action();
    },
  };
}
