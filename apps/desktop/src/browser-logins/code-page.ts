export type CodeStep =
  | { step: "find" }
  | { step: "fill"; expectedOrigin: string; code: string }
  | { step: "submit"; expectedOrigin: string };

export type CodeStepOutcome =
  | "none"
  | "found"
  | "filled"
  | "submitted"
  | "wrong-origin"
  | "foreign-action"
  | "unsupported";

export function runCodeStep(input: CodeStep): CodeStepOutcome {
  const isVisible = (element: Element): boolean =>
    element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const isUsable = (field: HTMLInputElement): boolean =>
    ["text", "tel", "number", "password"].includes(field.type) &&
    !field.disabled &&
    isVisible(field);
  const asksForCode = (field: HTMLInputElement): boolean => {
    const autocomplete = (field.getAttribute("autocomplete") ?? "")
      .toLowerCase()
      .split(/\s+/);
    if (autocomplete.includes("one-time-code")) return true;
    return [field.name, field.id].some((name) => {
      const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      return (
        (words === "code" &&
          (field.getAttribute("inputmode")?.toLowerCase() === "numeric" ||
            (field.maxLength >= 4 && field.maxLength <= 8))) ||
        /(?:^|[^a-z])(?:otp|totp|mfa|2fa|passcode)(?:[^a-z]|$)/.test(words) ||
        /(?:one[-_ ]?time|verification|security|factor)[-_ ]?(?:pass)?code/.test(
          words,
        )
      );
    });
  };

  const usable = [...document.querySelectorAll("input")].filter(isUsable);
  const field = usable.find(asksForCode);
  if (input.step === "find") return field ? "found" : "none";
  if (location.origin !== input.expectedOrigin) return "wrong-origin";
  if (!field) return "none";

  const { form } = field;
  const buttons = form
    ? [
        ...document.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
          "button, input",
        ),
      ].filter(
        (button) =>
          ["submit", "image"].includes(button.type) &&
          button.form === form &&
          isVisible(button),
      )
    : [];
  const button =
    buttons.find(
      (candidate) =>
        (field.compareDocumentPosition(candidate) &
          Node.DOCUMENT_POSITION_FOLLOWING) !==
        0,
    ) ?? buttons[0];
  for (const action of [
    form?.getAttribute("action"),
    button?.getAttribute("formaction"),
  ]) {
    if (!action) continue;
    const target = URL.canParse(action, document.baseURI)
      ? new URL(action, document.baseURI).origin
      : null;
    if (target !== input.expectedOrigin) return "foreign-action";
  }

  if (input.step === "fill") {
    if (field.readOnly) return "unsupported";
    const cells = usable
      .slice(usable.indexOf(field))
      .filter((cell) => cell.form === form && cell.maxLength === 1);
    const isSplit = field.maxLength === 1;
    if (isSplit && cells.length < input.code.length) return "unsupported";
    const values = isSplit ? [...input.code] : [input.code];
    let submitted = false;
    const noticeSubmit = (event: Event): void => {
      submitted ||= event.target === form;
    };
    window.addEventListener("submit", noticeSubmit, true);
    try {
      values.forEach((value, index) => {
        const target = isSplit ? cells[index] : field;
        if (!target) return;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(target, value);
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
      });
    } finally {
      window.removeEventListener("submit", noticeSubmit, true);
    }
    return submitted ? "submitted" : "filled";
  }

  if (!form) return "unsupported";
  const clickedButton = button && !button.disabled ? button : null;
  const method =
    clickedButton?.getAttribute("formmethod") ?? form.getAttribute("method");
  let blocked = false;
  const blockNativeSubmit = (event: Event): void => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    blocked = true;
  };
  if (method?.toLowerCase() !== "post")
    window.addEventListener("submit", blockNativeSubmit);
  try {
    if (clickedButton) clickedButton.click();
    else form.requestSubmit();
  } finally {
    window.removeEventListener("submit", blockNativeSubmit);
  }
  return blocked ? "unsupported" : "submitted";
}
