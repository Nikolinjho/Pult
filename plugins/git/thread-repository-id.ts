const THREAD_REPOSITORY_PREFIX = "thread-repo:";

function encodeBase64Url(value: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(value)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function decodeBase64Url(value: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) return null;
  try {
    const binary = atob(value.replace(/-/gu, "+").replace(/_/gu, "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export interface ThreadRepositoryRef {
  threadId: string;
  path: string;
}

export function threadRepositoryId(ref: ThreadRepositoryRef): string {
  return `${THREAD_REPOSITORY_PREFIX}${ref.threadId}:${encodeBase64Url(ref.path)}`;
}

export function parseThreadRepositoryId(id: string): ThreadRepositoryRef | null {
  if (!id.startsWith(THREAD_REPOSITORY_PREFIX)) return null;
  const rest = id.slice(THREAD_REPOSITORY_PREFIX.length);
  const separator = rest.indexOf(":");
  if (separator <= 0) return null;
  const path = decodeBase64Url(rest.slice(separator + 1));
  if (path === null || path.length === 0) return null;
  return { threadId: rest.slice(0, separator), path };
}
