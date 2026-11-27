import { describe, expect, it } from "vitest";
import { createDesktopBrowserCdpFrames } from "../src/desktop-browser-cdp-frames.js";

describe("идентификаторы главного фрейма CDP", () => {
  function createFrames() {
    const frames = createDesktopBrowserCdpFrames("scoped-page");
    frames.fromResult("Page.getFrameTree", {
      frameTree: { frame: { id: "native-main", url: "https://example.com" } },
    });
    return frames;
  }

  it("меняет индекс фрейма в DOMSnapshot без подмены текста в общей таблице строк", () => {
    const frames = createFrames();
    expect(
      frames.fromResult("DOMSnapshot.captureSnapshot", {
        strings: ["native-main", "child"],
        documents: [{ frameId: 0, nodes: { nodeValue: [0] } }, { frameId: 1 }],
      }),
    ).toEqual({
      strings: ["native-main", "child", "scoped-page"],
      documents: [{ frameId: 2, nodes: { nodeValue: [0] } }, { frameId: 1 }],
    });
  });

  it("согласует фреймы в событиях дерева доступности", () => {
    const frames = createFrames();
    expect(
      frames.fromEvent("Accessibility.loadComplete", {
        root: { nodeId: "ax-root", frameId: "native-main" },
      }),
    ).toEqual({ root: { nodeId: "ax-root", frameId: "scoped-page" } });
    expect(
      frames.fromEvent("Accessibility.nodesUpdated", {
        nodes: [{ nodeId: "ax-root", frameId: "native-main" }],
      }),
    ).toEqual({ nodes: [{ nodeId: "ax-root", frameId: "scoped-page" }] });
  });

  it("согласует дерево фреймов с targetId, сохраняя вложенные фреймы и данные страницы", () => {
    const frames = createFrames();
    expect(
      frames.fromResult("Page.getFrameTree", {
        frameTree: {
          frame: {
            id: "native-main",
            url: "https://example.com/native-main",
            name: "native-main",
          },
          childFrames: [{ frame: { id: "child", parentId: "native-main" } }],
        },
      }),
    ).toEqual({
      frameTree: {
        frame: {
          id: "scoped-page",
          url: "https://example.com/native-main",
          name: "native-main",
        },
        childFrames: [{ frame: { id: "child", parentId: "scoped-page" } }],
      },
    });
    expect(
      frames.toParams({
        frameId: "scoped-page",
        url: "https://example.com/scoped-page",
      }),
    ).toEqual({
      frameId: "native-main",
      url: "https://example.com/scoped-page",
    });
    expect(frames.toParams({ frameId: "child" })).toEqual({ frameId: "child" });
  });

  it("регистрирует контексты исполнения, жизненный цикл и родителя OOPIF на главном фрейме", () => {
    const frames = createFrames();
    expect(
      frames.fromEvent("Runtime.executionContextCreated", {
        context: {
          id: 7,
          auxData: { frameId: "native-main", isDefault: true },
        },
      }),
    ).toEqual({
      context: { id: 7, auxData: { frameId: "scoped-page", isDefault: true } },
    });
    expect(
      frames.fromEvent("Page.lifecycleEvent", {
        frameId: "native-main",
        name: "load",
      }),
    ).toEqual({ frameId: "scoped-page", name: "load" });
    expect(
      frames.fromEvent("Target.attachedToTarget", {
        targetInfo: {
          targetId: "oopif",
          parentFrameId: "native-main",
          parentId: "native-main",
        },
      }),
    ).toEqual({
      targetInfo: {
        targetId: "oopif",
        parentFrameId: "scoped-page",
        parentId: "scoped-page",
      },
    });
  });

  it("обновляет нативный id после навигации и не принимает дочерний фрейм за главный", () => {
    const frames = createFrames();
    expect(
      frames.fromEvent("Page.frameNavigated", {
        frame: { id: "replacement", url: "about:blank" },
      }),
    ).toEqual({ frame: { id: "scoped-page", url: "about:blank" } });
    frames.fromEvent("Page.frameNavigated", {
      frame: { id: "child", parentId: "replacement" },
    });
    frames.fromResult(
      "Page.getFrameTree",
      { frameTree: { frame: { id: "oopif" } } },
      "child-session",
    );
    expect(frames.toParams({ frameId: "scoped-page" })).toEqual({
      frameId: "replacement",
    });
  });

  it("не заменяет идентификаторы внутри результатов JavaScript, заголовков и аргументов", () => {
    const frames = createFrames();
    const value = {
      result: {
        type: "object",
        value: {
          id: "native-main",
          frameId: "native-main",
          text: "native-main",
        },
      },
    };
    expect(frames.fromResult("Runtime.evaluate", value)).toEqual(value);
    const request = {
      frameId: "native-main",
      request: { headers: { frameId: "native-main" }, postData: "native-main" },
    };
    expect(frames.fromEvent("Network.requestWillBeSent", request)).toEqual({
      ...request,
      frameId: "scoped-page",
    });
    const params = {
      expression: "scoped-page",
      arguments: [{ value: { frameId: "scoped-page" } }],
    };
    expect(frames.toParams(params)).toEqual(params);
  });

  it("согласует frameId в DOM без изменения текста и атрибутов", () => {
    const frames = createFrames();
    expect(
      frames.fromResult("DOM.getDocument", {
        root: {
          nodeId: 1,
          children: [
            {
              nodeId: 2,
              frameId: "native-main",
              nodeValue: "native-main",
              attributes: ["id", "native-main"],
            },
          ],
        },
      }),
    ).toEqual({
      root: {
        nodeId: 1,
        children: [
          {
            nodeId: 2,
            frameId: "scoped-page",
            nodeValue: "native-main",
            attributes: ["id", "native-main"],
          },
        ],
      },
    });
  });
});
