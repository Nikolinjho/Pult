import { jsonObjectSchema } from "@pult/domain";
import { z } from "zod";

type CdpObject = z.infer<typeof jsonObjectSchema>;
type CdpValue = CdpObject[string];

function object(value: CdpValue | undefined): CdpObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value
    : undefined;
}

export function createDesktopBrowserCdpFrames(targetId: string) {
  let mainFrameId = "";
  const outward = (value: CdpValue) =>
    mainFrameId !== "" && value === mainFrameId ? targetId : value;

  function fields(value: CdpObject): CdpObject {
    const result = { ...value };
    for (const key of ["frameId", "parentFrameId"]) {
      if (key in result) result[key] = outward(result[key]);
    }
    return result;
  }

  function frame(value: CdpObject): CdpObject {
    const result: CdpObject = { ...value, id: outward(value.id) };
    if ("parentId" in result) result.parentId = outward(result.parentId);
    return result;
  }

  function tree(value: CdpObject): CdpObject {
    const result = { ...value };
    const current = object(value.frame);
    if (current) result.frame = frame(current);
    if (Array.isArray(value.childFrames)) {
      result.childFrames = value.childFrames.map((child) => {
        const nested = object(child);
        return nested ? tree(nested) : child;
      });
    }
    return result;
  }

  function dom(value: CdpValue): CdpValue {
    if (Array.isArray(value)) return value.map(dom);
    const node = object(value);
    if (!node) return value;
    return Object.fromEntries(
      Object.entries(node).map(([key, child]) => [
        key,
        key === "frameId" ? outward(child) : dom(child),
      ]),
    );
  }

  function accessibility(value: CdpObject): CdpObject {
    const result = fields(value);
    const root = object(value.root);
    if (root) result.root = fields(root);
    if (Array.isArray(value.nodes)) {
      result.nodes = value.nodes.map((node) => {
        const current = object(node);
        return current ? fields(current) : node;
      });
    }
    return result;
  }

  function snapshot(value: CdpObject): CdpObject {
    const strings = value.strings;
    if (!Array.isArray(strings) || !Array.isArray(value.documents))
      return value;
    const targetIndex = strings.indexOf(targetId);
    const mappedIndex = targetIndex === -1 ? strings.length : targetIndex;
    let changed = false;
    const documents = value.documents.map((document) => {
      const current = object(document);
      if (
        !current ||
        typeof current.frameId !== "number" ||
        mainFrameId === "" ||
        strings[current.frameId] !== mainFrameId
      )
        return document;
      changed = true;
      return { ...current, frameId: mappedIndex };
    });
    return changed
      ? {
          ...value,
          strings: targetIndex === -1 ? [...strings, targetId] : strings,
          documents,
        }
      : value;
  }

  return {
    toParams(params: CdpObject): CdpObject {
      return params.frameId === targetId && mainFrameId !== ""
        ? { ...params, frameId: mainFrameId }
        : params;
    },
    fromResult(
      method: string,
      result: CdpObject,
      sessionId?: string,
    ): CdpObject {
      if (method === "Page.getFrameTree" || method === "Page.getResourceTree") {
        const current = object(result.frameTree);
        if (!current) throw new Error("Native CDP frame tree is missing");
        if (!sessionId) {
          mainFrameId = z
            .object({ frame: z.object({ id: z.string().min(1) }) })
            .parse(current).frame.id;
        }
        return { ...result, frameTree: tree(current) };
      }
      if (method.startsWith("DOM.")) return jsonObjectSchema.parse(dom(result));
      if (method === "DOMSnapshot.captureSnapshot") return snapshot(result);
      if (method.startsWith("Accessibility.")) return accessibility(result);
      return fields(result);
    },
    fromEvent(
      method: string,
      params: CdpObject,
      sessionId?: string,
    ): CdpObject {
      const navigated =
        method === "Page.frameNavigated" ? object(params.frame) : undefined;
      if (navigated && !sessionId && !navigated.parentId) {
        mainFrameId = z.string().min(1).parse(navigated.id);
      }
      const result = fields(params);
      if (navigated) result.frame = frame(navigated);
      if (method === "Runtime.executionContextCreated") {
        const context = object(params.context);
        const auxData = context && object(context.auxData);
        if (context && auxData)
          result.context = { ...context, auxData: fields(auxData) };
      }
      if (method.startsWith("Target.")) {
        const info = object(params.targetInfo);
        if (info) {
          const mapped = fields(info);
          if ("parentId" in mapped) mapped.parentId = outward(mapped.parentId);
          result.targetInfo = mapped;
        }
      }
      if (method.startsWith("Accessibility.")) return accessibility(result);
      return method.startsWith("DOM.")
        ? jsonObjectSchema.parse(dom(result))
        : result;
    },
  };
}
