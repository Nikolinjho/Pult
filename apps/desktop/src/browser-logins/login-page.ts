export interface PasswordForm {
  field: string;
  action: string | null;
}

export interface LoginPageInspection {
  origin: string;
  form: "password" | "identifier" | "unsupported" | "none";
  passwordForm?: PasswordForm;
}

export type FillOutcome =
  | "submitted"
  | "wrong-origin"
  | "foreign-action"
  | "no-form"
  | "unsupported";

export function inspectLoginPage(): LoginPageInspection {
  const isVisible = (element: Element): boolean => {
    if (typeof element.checkVisibility === "function") {
      return element.checkVisibility({
        checkOpacity: true,
        checkVisibilityCSS: true,
      });
    }
    if (getComputedStyle(element).visibility !== "visible") return false;
    for (
      let current: Element | null = element;
      current;
      current = current.parentElement
    ) {
      const style = getComputedStyle(current);
      if (
        current.hasAttribute("hidden") ||
        style.display === "none" ||
        style.opacity === "0"
      ) {
        return false;
      }
    }
    return true;
  };
  const isUsable = (field: HTMLInputElement): boolean =>
    !field.disabled && !field.readOnly && isVisible(field);
  const autocompleteOf = (field: HTMLInputElement): string[] =>
    (field.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/);

  const inputs = [...document.querySelectorAll("input")];
  const passwords = inputs.filter((field) => field.type === "password");
  const usablePasswords = passwords.filter(isUsable);
  const origin = location.origin;
  if (usablePasswords.length > 0) {
    const candidates = usablePasswords.filter(
      (field) =>
        field.form !== null &&
        passwords.filter((other) => other.form === field.form).length === 1 &&
        !autocompleteOf(field).some(
          (token) => token === "new-password" || token === "one-time-code",
        ),
    );
    const candidate = candidates[0];
    if (!candidate || candidates.length > 1)
      return { origin, form: "unsupported" };
    const action = candidate.form?.getAttribute("action")?.trim() ?? "";
    const target =
      /^(?:[?#]|$)/.test(action) || !URL.canParse(action, document.baseURI)
        ? null
        : new URL(action, document.baseURI);
    return {
      origin,
      form: "password",
      passwordForm: {
        field: candidate.name,
        action:
          target &&
          (target.pathname.split("/").filter(Boolean).at(-1) ?? "").replace(
            /;.*$/,
            "",
          ),
      },
    };
  }
  const identifiers = inputs.filter(
    (field) =>
      ["email", "text", "tel"].includes(field.type) &&
      isUsable(field) &&
      (field.type === "email" ||
        autocompleteOf(field).some(
          (token) => token === "username" || token === "email",
        ) ||
        /user|login|email/i.test(field.name)),
  );
  if (identifiers.length === 0) return { origin, form: "none" };
  return {
    origin,
    form:
      identifiers.length === 1 && identifiers[0]?.form
        ? "identifier"
        : "unsupported",
  };
}

export function fillLogin(input: {
  expectedOrigin: string;
  username: string;
  password: string | null;
}): { outcome: FillOutcome } {
  if (location.origin !== input.expectedOrigin) {
    return { outcome: "wrong-origin" };
  }

  const isVisible = (element: Element): boolean => {
    if (typeof element.checkVisibility === "function") {
      return element.checkVisibility({
        checkOpacity: true,
        checkVisibilityCSS: true,
      });
    }
    if (getComputedStyle(element).visibility !== "visible") return false;
    for (
      let current: Element | null = element;
      current;
      current = current.parentElement
    ) {
      const style = getComputedStyle(current);
      if (
        current.hasAttribute("hidden") ||
        style.display === "none" ||
        style.opacity === "0"
      ) {
        return false;
      }
    }
    return true;
  };
  const isUsable = (field: HTMLInputElement): boolean =>
    !field.disabled && !field.readOnly && isVisible(field);
  const autocompleteOf = (field: HTMLInputElement): string[] =>
    (field.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/);
  const isBefore = (first: Element, second: Element): boolean =>
    (first.compareDocumentPosition(second) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0;

  const inputs = [...document.querySelectorAll("input")];
  const textFields = inputs.filter(
    (field) =>
      ["email", "text", "tel"].includes(field.type) && isVisible(field),
  );
  const passwords = inputs.filter((field) => field.type === "password");
  const usablePasswords = passwords.filter(isUsable);
  let usernameField: HTMLInputElement | undefined;
  let passwordField: HTMLInputElement | undefined;
  if (usablePasswords.length > 0) {
    if (input.password === null) return { outcome: "no-form" };
    const candidates = usablePasswords.filter(
      (field) =>
        field.form !== null &&
        passwords.filter((other) => other.form === field.form).length === 1 &&
        !autocompleteOf(field).some(
          (token) => token === "new-password" || token === "one-time-code",
        ),
    );
    const candidate = candidates[0];
    if (!candidate || candidates.length > 1) return { outcome: "unsupported" };
    passwordField = candidate;
    usernameField = textFields
      .filter(
        (field) => field.form === candidate.form && isBefore(field, candidate),
      )
      .at(-1);
  } else {
    if (input.password !== null) return { outcome: "no-form" };
    const identifiers = textFields.filter(
      (field) =>
        isUsable(field) &&
        (field.type === "email" ||
          autocompleteOf(field).some(
            (token) => token === "username" || token === "email",
          ) ||
          /user|login|email/i.test(field.name)),
    );
    if (identifiers.length === 0) return { outcome: "no-form" };
    if (identifiers.length > 1) return { outcome: "unsupported" };
    usernameField = identifiers[0];
  }

  const lastField = passwordField ?? usernameField;
  const form = lastField?.form;
  if (!lastField || !form) return { outcome: "unsupported" };

  const submitButtons = [
    ...document.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      "button, input",
    ),
  ].filter(
    (button) =>
      ["submit", "image"].includes(button.type) &&
      button.form === form &&
      isVisible(button),
  );
  const submitButton =
    submitButtons.find((button) => isBefore(lastField, button)) ??
    submitButtons[0];
  const actions = [
    form.getAttribute("action"),
    submitButton?.getAttribute("formaction"),
  ];
  for (const action of actions) {
    if (!action) continue;
    const target = URL.canParse(action, document.baseURI)
      ? new URL(action, document.baseURI).origin
      : null;
    if (target !== input.expectedOrigin) return { outcome: "foreign-action" };
  }

  const setValue = (field: HTMLInputElement, value: string): void => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  };
  if (usernameField && isUsable(usernameField)) {
    setValue(usernameField, input.username);
  }
  if (passwordField && input.password !== null) {
    setValue(passwordField, input.password);
  }

  const remember = inputs.find(
    (field) =>
      field.type === "checkbox" &&
      field.form === form &&
      !field.disabled &&
      /remember|keep me signed in|запомн/i.test(
        [
          field.name,
          field.id,
          field.getAttribute("aria-label") ?? "",
          ...[...(field.labels ?? [])].map((label) => label.textContent ?? ""),
        ]
          .join(" ")
          .replace(/\s+/g, " "),
      ),
  );
  if (remember && !remember.checked) remember.click();

  const clickedButton =
    submitButton && !submitButton.disabled ? submitButton : null;
  const method =
    clickedButton?.getAttribute("formmethod") ?? form.getAttribute("method");
  const needsPageHandler = method?.toLowerCase() !== "post";
  let blocked = false;
  const blockNativeSubmit = (event: Event): void => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    blocked = true;
  };
  if (needsPageHandler) window.addEventListener("submit", blockNativeSubmit);
  try {
    if (clickedButton) clickedButton.click();
    else form.requestSubmit();
  } finally {
    window.removeEventListener("submit", blockNativeSubmit);
  }
  return { outcome: blocked ? "unsupported" : "submitted" };
}

export function pageCall<TInput, TResult>(
  fn: (input: TInput) => TResult,
  input: TInput,
): string {
  return `(${fn.toString()})(${JSON.stringify(input)})`;
}
