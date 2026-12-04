import { isImeComposing } from "@pult/shared-ui/lib/ime-keyboard";
import { getActiveComposer } from "./active-composer";
import { isEditableKeyboardTarget } from "./app-keybindings";

const controls = [
  "a[href]",
  "button",
  "summary",
  "[role=button]",
  "[role=menuitem]",
  "[role=textbox]",
  "[role=combobox]",
  "[role=listbox]",
  "[role=tree]",
  "[role=grid]",
  "[data-app-terminal]",
  "[data-app-browser]",
  "[data-app-file-preview]",
  "[data-pult-portaled-overlay]",
  "[role=dialog]",
  "[role=menu]",
].join(",");

export function typeIntoActiveChat(
  event: KeyboardEvent,
  modalOpen: () => boolean,
) {
  if (
    event.defaultPrevented ||
    isImeComposing(event) ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    !/^[^\s\p{C}]$/u.test(event.key)
  )
    return;
  const target = event.target;
  if (
    !(target instanceof HTMLElement) ||
    isEditableKeyboardTarget(target) ||
    target.closest(controls)
  )
    return;
  const composer = getActiveComposer(target);
  const shell = composer?.shell();
  const thread = shell?.closest("[data-thread-window]");
  if (
    !composer ||
    !shell ||
    !thread ||
    shell.getAttribute("data-app-composer-role") !== "primary"
  )
    return;
  const doc = target.ownerDocument;
  if (
    target !== doc.body &&
    target !== doc.documentElement &&
    !thread.contains(target)
  )
    return;
  if (doc.getSelection()?.isCollapsed === false || modalOpen()) return;
  if (
    doc.querySelector(
      "[data-pult-portaled-overlay][data-state=open], [role=menu][data-state=open], [role=listbox][data-state=open]",
    )
  )
    return;
  if (composer.typeText(event.key)) event.preventDefault();
}
