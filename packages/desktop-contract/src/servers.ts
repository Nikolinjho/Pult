import { z } from "zod";

export const pultDesktopServerChoiceSchema = z
  .object({
    id: z.string().min(1).max(256),
    name: z.string().min(1),
    origin: z.url(),
    kind: z.enum(["local", "account", "custom"]),
    active: z.boolean(),
  })
  .strict();
export const pultDesktopServerChoicesSchema = z.array(
  pultDesktopServerChoiceSchema,
);
export type PultDesktopServerChoice = z.infer<typeof pultDesktopServerChoiceSchema>;

export const pultDesktopConnectServersSkipReasonSchema = z.enum([
  "no-credential",
  "plugin-disabled",
  "not-paired",
  "unauthorized",
  "unavailable",
]);
export type PultDesktopConnectServersSkipReason = z.infer<
  typeof pultDesktopConnectServersSkipReasonSchema
>;

const CONNECT_SIGN_IN_LABELS: Partial<
  Record<PultDesktopConnectServersSkipReason, string>
> = {
  "no-credential": "Sign in to Pult Connect…",
  unauthorized: "Sign in to Pult Connect again…",
};

export function pultDesktopConnectSignInLabel(
  reason: PultDesktopConnectServersSkipReason | null,
): string | null {
  return reason === null ? null : (CONNECT_SIGN_IN_LABELS[reason] ?? null);
}

export const pultDesktopServerListSchema = z
  .object({
    servers: pultDesktopServerChoicesSchema,
    connectServersSkipReason:
      pultDesktopConnectServersSkipReasonSchema.nullable(),
  })
  .strict();
export type PultDesktopServerList = z.infer<typeof pultDesktopServerListSchema>;
