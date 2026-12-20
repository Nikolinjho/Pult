// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { toast as sonnerToast } from "sonner";
import { AppToasterView } from "@/components/AppToasterView";
import { AppToastContent, appToast } from "@/components/ui/app-toast";
import { createPluginToast } from "./plugin-toast";
import {
  getNotificationCenterState,
  getNotifications,
  openNotificationCenter,
  recordNotification,
  resetNotificationStore,
  toggleNotificationRead,
  type RecordNotificationParams,
} from "./notification-store";

afterEach(() => {
  cleanup();
  appToast.dismiss();
  vi.restoreAllMocks();
  resetNotificationStore();
});

describe("Статус уведомлений", () => {
  const notice: RecordNotificationParams = {
    title: "Report",
    description: "Queued",
    tone: "message",
    createdAt: 1,
    toastId: 0,
  };

  it.each([
    { title: "New report" },
    { description: null },
    { tone: "error" as const },
  ])("возвращает запись в непрочитанные при изменении %o", (change) => {
    const id = recordNotification(notice);
    toggleNotificationRead(id);
    expect(recordNotification({ ...notice, ...change })).toBe(id);
    expect(getNotifications()).toMatchObject([{ id, read: false, ...change }]);
  });

  it("сохраняет отметку при обновлении времени и повторном создании той же ссылки", () => {
    const description = (to: string) => (
      <>
        Open{" "}
        <a href={to} style={{ textDecoration: "underline" }} onClick={() => {}}>
          report
        </a>
      </>
    );
    const id = recordNotification({
      ...notice,
      description: description("#a"),
    });
    toggleNotificationRead(id);
    recordNotification({
      ...notice,
      createdAt: 2,
      description: description("#a"),
    });
    expect(getNotifications()).toMatchObject([
      { id, read: true, createdAt: 2 },
    ]);
    recordNotification({ ...notice, description: description("#b") });
    expect(getNotifications()).toMatchObject([{ id, read: false }]);
  });

  it("различает записи без идентификатора и снимает фокус при вытеснении самой старой", () => {
    const first = recordNotification({ ...notice, toastId: null });
    toggleNotificationRead(first);
    openNotificationCenter(first);
    for (let i = 0; i < 200; i++) {
      recordNotification({ ...notice, toastId: null });
    }
    expect(getNotifications()).toHaveLength(200);
    expect(
      getNotifications().some((item) => item.read || item.id === first),
    ).toBe(false);
    expect(getNotificationCenterState().focusedId).toBeNull();
  });
});

describe("toast history", () => {
  it("collapses a toast that is replaced by its result into one entry", () => {
    appToast.message("Installing…", { id: "install" });
    appToast.error("Install failed", {
      id: "install",
      description: 'Could not resolve "@radix-ui/react-tabs"',
    });

    expect(getNotifications()).toHaveLength(1);
    expect(getNotifications()[0]?.tone).toBe("error");
    expect(getNotifications()[0]?.description).toBe(
      'Could not resolve "@radix-ui/react-tabs"',
    );
  });

  it("renders and records plugin toasts through core's toast", async () => {
    render(<AppToasterView />);
    const toast = createPluginToast(sonnerToast);

    act(() => {
      toast.error("Sandbox boot failed", { description: "exit code 1" });
    });

    const title = await screen.findByText("Sandbox boot failed");
    expect(title.dataset.testid).toBe("app-toast-title");
    expect(
      title
        .closest(".pult-app-toast")
        ?.querySelector('[aria-label="Dismiss notification"]'),
    ).not.toBeNull();
    expect(getNotifications()[0]).toMatchObject({
      tone: "error",
      title: "Sandbox boot failed",
      description: "exit code 1",
    });

    let resolve: (value: string) => void = () => {};
    act(() => {
      toast.promise(new Promise<string>((done) => (resolve = done)), {
        id: "deploy",
        loading: "Deploying",
        success: (value) => `Deployed ${value}`,
      });
    });
    await waitFor(() => expect(screen.getByText("Deploying")).toBeDefined());
    await act(async () => resolve("v2"));
    await waitFor(() => expect(screen.getByText("Deployed v2")).toBeDefined());
    act(() => {
      toast.dismiss();
    });
    await waitFor(() => {
      expect(screen.queryAllByTestId("app-toast-title")).toHaveLength(0);
    });
  });
});

describe("truncated toast descriptions", () => {
  function renderToast() {
    render(
      <AppToastContent
        title="Installing the plugin failed"
        description="a very long esbuild error"
        tone="error"
        notificationId="notification-7"
      />,
    );
  }

  function mockWidths(scrollWidth: number, clientWidth: number) {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.testid === "app-toast-description"
          ? scrollWidth
          : clientWidth;
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
      clientWidth,
    );
  }

  it("offers Show more only when the description does not fit", () => {
    mockWidths(300, 300);
    renderToast();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();

    cleanup();
    mockWidths(600, 300);
    renderToast();
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeNull();
  });

  it("offers full details when wrapped text exceeds the visible height", () => {
    mockWidths(300, 300);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(80);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.testid === "app-toast-description" ? 160 : 20;
      },
    );
    renderToast();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(getNotificationCenterState().focusedId).toBe("notification-7");
  });
});
