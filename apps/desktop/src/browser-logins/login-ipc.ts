import {
  pultBrowserCodeAnswerSchema,
  pultBrowserLoginInputSchema,
} from "@pult/desktop-contract";
import { ipcMain } from "electron";
import { z } from "zod";
import {
  PULT_DESKTOP_BROWSER_LOGINS_CANCEL_CODE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_ENTER_CODE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_FIND_IN_KEYCHAIN_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_REMOVE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SET_ENABLED_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SET_PERSIST_SESSIONS_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_MANUALLY_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_ONCE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_STOP_OFFERING_CHANNEL,
} from "../desktop-browser-ipc.js";
import type { LoginSettings } from "./login-settings.js";

const loginUrlSchema = pultBrowserLoginInputSchema.pick({ loginUrl: true });
const loginRefSchema = z.object({ id: z.string().min(1) }).strict();

export function registerBrowserLoginsIpc(
  applicationWindows: ReadonlySet<number>,
  settings: () => LoginSettings | null,
): void {
  function handle<T>(
    channel: string,
    schema: z.ZodType<T>,
    run: (settings: LoginSettings, request: T) => unknown,
  ): void {
    ipcMain.handle(channel, async (event, payload: unknown) => {
      if (
        !applicationWindows.has(event.sender.id) ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new Error("Automatic sign-in is not available here");
      const parsed = schema.safeParse(payload);
      if (!parsed.success) throw new Error("Invalid automatic sign-in request");
      const current = settings();
      if (current === null) throw new Error("Automatic sign-in is unavailable");
      return await run(current, parsed.data);
    });
  }

  handle(PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL, z.undefined(), (logins) =>
    logins.get(),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_FIND_IN_KEYCHAIN_CHANNEL,
    loginUrlSchema,
    (logins, { loginUrl }) => logins.findInKeychain(loginUrl),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL,
    pultBrowserLoginInputSchema,
    (logins, input) => logins.save(input),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_ONCE_CHANNEL,
    pultBrowserLoginInputSchema,
    (logins, input) => logins.signInOnce(input),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_STOP_OFFERING_CHANNEL,
    loginUrlSchema,
    (logins, { loginUrl }) => logins.stopOffering(loginUrl),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_SET_ENABLED_CHANNEL,
    loginRefSchema.extend({ enabled: z.boolean() }),
    (logins, { id, enabled }) => logins.setEnabled(id, enabled),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_REMOVE_CHANNEL,
    loginRefSchema,
    (logins, { id }) => logins.remove(id),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL,
    loginRefSchema,
    (logins, { id }) => logins.retry(id),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_MANUALLY_CHANNEL,
    loginRefSchema,
    (logins, { id }) => logins.signInManually(id),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_ENTER_CODE_CHANNEL,
    pultBrowserCodeAnswerSchema,
    (logins, { requestId, code }) => logins.enterCode(requestId, code),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_CANCEL_CODE_CHANNEL,
    pultBrowserCodeAnswerSchema.pick({ requestId: true }),
    (logins, { requestId }) => logins.cancelCode(requestId),
  );
  handle(
    PULT_DESKTOP_BROWSER_LOGINS_SET_PERSIST_SESSIONS_CHANNEL,
    z.object({ enabled: z.boolean() }).strict(),
    (logins, { enabled }) => logins.setPersistSessions(enabled),
  );
}
