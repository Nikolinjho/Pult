const MERGE_REQUEST_SEGMENT = "mr";

export function mergeRequestSubPath(key: string): string {
  return `${MERGE_REQUEST_SEGMENT}/${key}`;
}

export function mergeRequestKeyFromSubPath(subPath: string): string | null {
  const segments = subPath
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  if (segments[0] !== MERGE_REQUEST_SEGMENT || segments.length < 2) return null;
  return segments.slice(1).join("/");
}
