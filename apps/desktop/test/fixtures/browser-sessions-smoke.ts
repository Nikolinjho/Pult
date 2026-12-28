import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, session } from "electron";
import { z } from "zod";
import type { KeychainStore } from "../../src/browser-logins/keychain.js";
import { createSessionCookieStore } from "../../src/browser-logins/session-cookies.js";
import { PULT_BROWSER_PARTITION } from "../../src/desktop-browser-view.js";

const configSchema = z.object({
  directory: z.string(),
  keyFile: z.string(),
  resultFile: z.string(),
  origin: z.string(),
  pages: z.array(z.string()),
});

async function main() {
  const config = configSchema.parse(
    JSON.parse(readFileSync(z.string().parse(process.argv.at(-1)), "utf8")),
  );
  const userData = join(config.directory, "user-data");
  app.setPath("userData", userData);
  app.disableHardwareAcceleration();
  app.on("window-all-closed", () => {});
  await app.whenReady();
  const items = new Map<string, string>();
  if (existsSync(config.keyFile))
    items.set(
      "Pult Browser Sessions/session-key",
      readFileSync(config.keyFile, "utf8"),
    );
  const keychain: KeychainStore = {
    read: async (service, account) =>
      items.get(`${service}/${account}`) ?? null,
    async write(service, account, secret) {
      items.set(`${service}/${account}`, secret);
      writeFileSync(config.keyFile, secret, { mode: 0o600 });
    },
    async remove(service, account) {
      items.delete(`${service}/${account}`);
    },
  };
  const browserSession = session.fromPartition(PULT_BROWSER_PARTITION);
  const list = async () =>
    (await browserSession.cookies.get({ url: config.origin }))
      .map((cookie) => ({
        name: cookie.name,
        session: cookie.session,
        hasExpiry: cookie.expirationDate !== undefined,
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  const store = createSessionCookieStore({
    cookies: browserSession.cookies,
    file: join(userData, "browser-sessions.json"),
    keychain,
    enabled: true,
    now: Date.now,
    log: (message) => console.error(message),
  });
  const beforeRestore = await list();
  const outcome = await store.restore();
  store.start();
  const afterRestore = await list();
  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: browserSession },
  });
  for (const page of config.pages) await window.loadURL(config.origin + page);
  const atQuit = await list();
  await store.flush();
  await browserSession.cookies.flushStore();
  store.dispose();
  window.destroy();
  writeFileSync(
    config.resultFile,
    JSON.stringify({ beforeRestore, outcome, afterRestore, atQuit }),
  );
  app.quit();
}

void main().catch((error) => {
  console.error(error);
  app.exit(1);
});
