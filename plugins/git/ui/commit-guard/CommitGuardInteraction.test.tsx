// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginPendingInteractionProps } from "@pult/plugin-sdk/app";
import { CommitGuardInteraction } from "./CommitGuardInteraction.js";

function renderCard(payload: unknown) {
  const submit = vi.fn(async () => {});
  const cancel = vi.fn(async () => {});
  const interaction = {
    id: "int_alpha",
    threadId: "thr_alpha",
    payload,
  } as unknown as PluginPendingInteractionProps["interaction"];
  render(
    <CommitGuardInteraction
      interaction={interaction}
      submit={submit}
      cancel={cancel}
    />,
  );
  return { submit, cancel };
}

afterEach(() => {
  cleanup();
});

const payload = {
  operation: "commit",
  command: 'git commit -m "fix(cart): round totals once"',
  defaultBranch: "main",
  branchName: "fix/round-totals-once",
  repositoryName: "storefront",
  projectName: "Storefront",
};

describe("CommitGuardInteraction", () => {
  it.each([
    ["Create branch fix/round-totals-once and commit", "branch"],
    ["Commit to main anyway", "allow"],
    ["Cancel", "cancel"],
  ])("кнопка «%s» отправляет выбор %s", (label, choice) => {
    const { submit } = renderCard(payload);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(submit).toHaveBeenCalledWith({ choice });
  });

  it("подписывает кнопки под push", () => {
    renderCard({ ...payload, operation: "push" });
    expect(
      screen.getByRole("button", {
        name: "Create branch fix/round-totals-once and push it",
      }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Push to main anyway" }))
      .toBeTruthy();
  });

  it("называет репозиторий и проект, чью настройку менять", () => {
    renderCard(payload);
    expect(screen.getByText("storefront")).toBeTruthy();
    expect(
      screen.getByText(
        "Change this in Settings → Projects → Storefront → Commits to the default branch.",
      ),
    ).toBeTruthy();
  });

  it("объясняет, почему спрашивает про репозиторий без проекта", () => {
    renderCard({ ...payload, projectName: null });
    expect(
      screen.getByText(
        "No Pult project uses this repository, so Pult asks. Add it as a project to change this.",
      ),
    ).toBeTruthy();
  });

  it("позволяет отменить нераспознанный запрос", () => {
    const { cancel } = renderCard({ operation: "rebase" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalled();
  });
});
