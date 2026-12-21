import type { PluginFileOpenerSource } from "@pult/plugin-sdk/app";

const PDF_MIME_TYPE = "application/pdf";

function encodePathSegments(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function resolvePdfUrl(
  path: string,
  source: PluginFileOpenerSource,
): string | null {
  const filePath = encodePathSegments(path.replace(/^\/+/u, ""));
  switch (source.kind) {
    case "workspace":
      if (source.environmentId !== null) {
        return `/api/v1/environments/${encodeURIComponent(source.environmentId)}/files/${filePath}`;
      }
      if (source.projectId !== null) {
        const projectPath = `/api/v1/projects/${encodeURIComponent(source.projectId)}`;
        return source.experimental_hostId
          ? `${projectPath}/hosts/${encodeURIComponent(source.experimental_hostId)}/files/${filePath}`
          : `${projectPath}/files/${filePath}`;
      }
      return null;
    case "host":
      return source.threadId === null
        ? null
        : `/api/v1/threads/${encodeURIComponent(source.threadId)}/host-files/${filePath}`;
    case "thread-storage":
      return source.threadId === null
        ? null
        : `/api/v1/threads/${encodeURIComponent(source.threadId)}/thread-storage/files/${filePath}`;
  }
}

function normalizeMimeType(value: string): string {
  return value.split(";", 1)[0]!.trim().toLowerCase();
}

export class PdfLoadError extends Error {
  constructor(
    message: string,
    readonly russianMessage: string,
  ) {
    super(message);
  }
}

function requirePdfMimeType(value: string | null): void {
  if (value === null || normalizeMimeType(value) !== PDF_MIME_TYPE) {
    throw new PdfLoadError(
      "The file response was not a PDF.",
      "Сервер вернул файл другого формата.",
    );
  }
}

export async function loadPdfBlob(
  url: string,
  signal: AbortSignal,
): Promise<Blob> {
  const response = await fetch(url, { credentials: "same-origin", signal });
  if (!response.ok) {
    throw new PdfLoadError(
      `PDF request failed with status ${response.status}.`,
      `Сервер вернул код ${response.status}.`,
    );
  }
  requirePdfMimeType(response.headers.get("content-type"));
  return response.blob();
}
