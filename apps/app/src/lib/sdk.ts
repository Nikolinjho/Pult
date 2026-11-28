import { createBrowserPultSdk } from "@pult/sdk/browser";
import { fetchWithAppSurface } from "./app-surface";

const BASE_URL =
  typeof window === "undefined" ? "http://localhost" : window.location.origin;

export const sdk = createBrowserPultSdk({
  baseUrl: BASE_URL,
  fetch: fetchWithAppSurface,
});

export { PultHttpError } from "@pult/sdk/browser";
