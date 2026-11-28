import { z } from "zod";

const isoUtcDateTimeSchema = z.iso.datetime();

const pultDesktopVersionFeedFileSchema = z.object({
  url: z.string().min(1),
  sha512: z.string().min(1),
  size: z.number().int().nonnegative(),
});

export const pultDesktopVersionFeedPlatformSchema = z.enum([
  "macos",
  "linux",
  "windows",
]);
export type PultDesktopVersionFeedPlatform = z.infer<
  typeof pultDesktopVersionFeedPlatformSchema
>;

export const pultDesktopVersionFeedSchema = z.object({
  schemaVersion: z.literal(1),
  channel: z.enum(["latest", "nightly"]),
  platform: pultDesktopVersionFeedPlatformSchema,
  version: z.string().min(1),
  releaseDate: isoUtcDateTimeSchema,
  releaseName: z.string().min(1),
  releaseNotes: z.string().nullable(),
  minimumSystemVersion: z.string().min(1).nullable(),
  files: z.array(pultDesktopVersionFeedFileSchema).min(1),
  path: z.string().min(1),
  sha512: z.string().min(1),
  stagingPercentage: z.number().min(0).max(100).nullable(),
});
export type PultDesktopVersionFeed = z.infer<typeof pultDesktopVersionFeedSchema>;

const PULT_DESKTOP_VERSION_FEED_FILE_NAMES = {
  linux: "desktop-version-linux.json",
  macos: "desktop-version.json",
  windows: "desktop-version-windows.json",
} as const satisfies Record<PultDesktopVersionFeedPlatform, string>;

export function createPultDesktopVersionFeedFileName(
  platform: PultDesktopVersionFeedPlatform,
): string {
  return PULT_DESKTOP_VERSION_FEED_FILE_NAMES[platform];
}
