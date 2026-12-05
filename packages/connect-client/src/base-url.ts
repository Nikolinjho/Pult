const BASE_URL_ERROR =
  "PULT_CONNECT_BASE_URL must be a bare https:// origin, or an http://<name>.localhost:<port> origin for local development";

export function resolveConnectBaseUrl(env: NodeJS.ProcessEnv): string | null {
  const configured = env.PULT_CONNECT_BASE_URL?.trim();
  if (!configured) return null;

  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error(BASE_URL_ERROR);
  }
  const bareOrigin =
    url.username.length === 0 &&
    url.password.length === 0 &&
    (url.pathname === "" || url.pathname === "/") &&
    url.search.length === 0 &&
    url.hash.length === 0;
  const localDevelopment =
    url.protocol === "http:" &&
    url.hostname.endsWith(".localhost") &&
    url.port.length > 0;
  if (!bareOrigin || (url.protocol !== "https:" && !localDevelopment)) {
    throw new Error(BASE_URL_ERROR);
  }
  return url.origin;
}
