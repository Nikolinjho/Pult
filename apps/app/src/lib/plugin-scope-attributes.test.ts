// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

async function freshKeepPluginScopeAttributes(): Promise<() => void> {
  vi.resetModules();
  const module = await import("./plugin-scope-attributes");
  return module.keepPluginScopeAttributes;
}

function settleMutations(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function scopeAttributes(element: Element): string[] {
  return element
    .getAttributeNames()
    .filter((name) => name.startsWith("data-pult-plugin-scope-"));
}

describe("keepPluginScopeAttributes", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("gives every element a plugin labels the old way its scope attribute", async () => {
    const existing = document.createElement("div");
    existing.setAttribute("data-pult-plugin", "early");
    document.body.append(existing);

    const keepPluginScopeAttributes = await freshKeepPluginScopeAttributes();
    keepPluginScopeAttributes();
    expect(scopeAttributes(existing)).toEqual(["data-pult-plugin-scope-early"]);

    const slot = document.createElement("div");
    slot.dataset.pultPluginRoot = "";
    slot.dataset.pultPlugin = "gone-fishing";
    const nested = document.createElement("section");
    nested.setAttribute("data-pult-plugin", "nested");
    slot.append(nested);
    document.body.append(slot);
    const later = document.createElement("div");
    document.body.append(later);
    await settleMutations();
    later.dataset.pultPlugin = "later";
    await settleMutations();

    expect(scopeAttributes(slot)).toEqual([
      "data-pult-plugin-scope-gone-fishing",
    ]);
    expect(scopeAttributes(nested)).toEqual(["data-pult-plugin-scope-nested"]);
    expect(scopeAttributes(later)).toEqual(["data-pult-plugin-scope-later"]);
  });

  it("moves the scope attribute when an element changes plugin and skips invalid ids", async () => {
    const keepPluginScopeAttributes = await freshKeepPluginScopeAttributes();
    keepPluginScopeAttributes();
    const element = document.createElement("div");
    element.setAttribute("data-pult-plugin", "first");
    const invalid = document.createElement("div");
    invalid.setAttribute("data-pult-plugin", "Not A Plugin");
    document.body.append(element, invalid);
    await settleMutations();

    element.setAttribute("data-pult-plugin", "second");
    await settleMutations();

    expect(scopeAttributes(element)).toEqual(["data-pult-plugin-scope-second"]);
    expect(scopeAttributes(invalid)).toEqual([]);
  });
});
