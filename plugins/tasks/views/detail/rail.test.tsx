// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  installTestPluginRuntime,
  renderSlot,
} from "@pult/plugin-sdk/testing/app";
import { makeTask, rpcInput } from "../../test-fixtures.js";

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

installTestPluginRuntime();
const { PropertiesRail } = await import("./rail");

function RailHarness(props: ComponentProps<typeof PropertiesRail>) {
  return <PropertiesRail {...props} />;
}

afterEach(cleanup);

const PROJECT_ID = "01HZZZZZZZZZZZZZZZZZZZZZP1";
const PULT_PROJECT_ID = "proj_bb0000000000000000000001";

function projectRow(linkedPultProjectId: string | null) {
  return {
    id: PROJECT_ID,
    name: "Tasks Plugin",
    prefix: "TSK",
    nextTaskNumber: 6,
    color: "blue",
    folderId: null,
    linkedPultProjectId,
    createdAt: "2026-07-15T00:00:00.000Z",
  };
}

const task = makeTask({
  id: "01HZZZZZZZZZZZZZZZZZZZZZT5",
  projectId: PROJECT_ID,
  number: 5,
  key: "TSK-5",
  title: "Ship the rail",
  position: 1,
});

const HOME_PROJECT = {
  ...projectRow(null),
  id: "01HZZZZZZZZZZZZZZZZZZZZZP2",
  name: "Home",
  prefix: "HOME",
  color: "purple",
};

function railProps(
  linkedPultProjectId: string | null,
  onMoveToProject: (projectId: string) => void = () => {},
) {
  const project = projectRow(linkedPultProjectId);
  return {
    task,
    project,
    projects: [project, HOME_PROJECT],
    labels: [],
    threads: [],
    presets: [],
    onUpdate: () => {},
    onMoveToProject,
    onError: () => {},
  };
}

describe("Метки в деталях задачи", () => {
  it("показывает ошибку создания, сохраняет запрос и позволяет повторить Enter", async () => {
    const added = "01HZZZZZZZZZZZZZZZZZZZZZL1";
    const updates: unknown[] = [];
    let attempts = 0;
    const slot = renderSlot(
      { component: RailHarness },
      {
        ...railProps(null),
        onUpdate: (patch) => updates.push(patch),
      },
      {
        rpc: {
          listPultProjects: () => ({ pultProjects: [] }),
          createLabel: () => {
            if (++attempts === 1) throw new Error("offline");
            return {
              label: {
                id: added,
                projectId: PROJECT_ID,
                name: "Form",
                color: "blue",
              },
            };
          },
        },
      },
    );
    fireEvent.click(slot.getByRole("button", { name: "Edit labels" }));
    const search = await slot.findByRole("combobox", { name: "Add labels" });
    fireEvent.change(search, { target: { value: "Form" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect((await slot.findByRole("alert")).textContent).toContain("offline");
    expect(search).toHaveProperty("value", "Form");
    expect(updates).toEqual([]);
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => expect(updates).toEqual([{ labelIds: [added] }]));
    expect(slot.queryByRole("alert")).toBeNull();
  });
});

describe("project rail control", () => {
  it("moves the task only when a different project is picked", async () => {
    const moves: string[] = [];
    const slot = renderSlot(
      { component: RailHarness },
      railProps(null, (projectId) => moves.push(projectId)),
      { rpc: { listPultProjects: () => ({ pultProjects: [] }) } },
    );
    fireEvent.click(slot.getByRole("button", { name: "Move to project" }));
    fireEvent.click(await slot.findByRole("option", { name: /Tasks Plugin/ }));
    expect(moves).toEqual([]);

    fireEvent.click(slot.getByRole("button", { name: "Move to project" }));
    fireEvent.click(await slot.findByRole("option", { name: /Home/ }));
    expect(moves).toEqual([HOME_PROJECT.id]);
  });
});

describe("dispatch target rail control", () => {
  it("links a discovered Pult project", async () => {
    const updateCalls: Array<Record<string, unknown>> = [];
    const slot = renderSlot({ component: RailHarness }, railProps(null), {
      rpc: {
        listPultProjects: () => ({
          pultProjects: [{ id: PULT_PROJECT_ID, name: "Pult monorepo" }],
        }),
        updateProject: (raw: unknown) => {
          const input = rpcInput(raw);
          updateCalls.push(input);
          return {
            project: {
              ...projectRow(input.linkedPultProjectId as string | null),
            },
          };
        },
      },
    });
    fireEvent.click(slot.getByRole("button", { name: "Edit dispatch target" }));
    fireEvent.click(await slot.findByLabelText("Linked Pult project"));
    fireEvent.click(await slot.findByRole("option", { name: "Pult monorepo" }));
    fireEvent.click(slot.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(updateCalls).toHaveLength(1));
    expect(updateCalls[0]).toEqual({
      projectId: PROJECT_ID,
      linkedPultProjectId: PULT_PROJECT_ID,
    });
  });

  it("shows the linked Pult project's name and unlinks it", async () => {
    const updateCalls: Array<Record<string, unknown>> = [];
    const slot = renderSlot(
      { component: RailHarness },
      railProps(PULT_PROJECT_ID),
      {
        rpc: {
          listPultProjects: () => ({
            pultProjects: [{ id: PULT_PROJECT_ID, name: "Pult monorepo" }],
          }),
          updateProject: (raw: unknown) => {
            const input = rpcInput(raw);
            updateCalls.push(input);
            return {
              project: {
                ...projectRow(input.linkedPultProjectId as string | null),
              },
            };
          },
        },
      },
    );
    const trigger = slot.getByRole("button", {
      name: "Edit dispatch target",
    });
    await slot.findByText("Pult monorepo");

    fireEvent.click(trigger);
    fireEvent.click(await slot.findByRole("button", { name: "Unlink" }));
    await waitFor(() => expect(updateCalls).toHaveLength(1));
    expect(updateCalls[0]).toEqual({
      projectId: PROJECT_ID,
      linkedPultProjectId: null,
    });
  });
});
