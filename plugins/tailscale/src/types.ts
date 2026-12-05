import { z } from "zod";

export const TAILSCALE_REALTIME_CHANNEL = "tailscale";

export const tailscaleStateSchema = z.enum([
  "not-installed",
  "not-running",
  "logged-out",
  "needs-approval",
  "needs-magicdns",
  "needs-https",
  "not-served",
  "conflict",
  "served",
  "error",
]);

export type TailscaleState = z.infer<typeof tailscaleStateSchema>;

export const tailscaleServeSchema = z
  .object({
    port: z.number().int().min(1).max(65535),
    url: z.string(),
    owner: z.enum(["pult", "adopted"]),
    funnel: z.boolean(),
  })
  .strict();

export type TailscaleServe = z.infer<typeof tailscaleServeSchema>;

export const tailscaleProbeSchema = z
  .object({
    result: z.enum(["ok", "no-answer", "other-server"]),
    error: z.string().nullable(),
    checkedAt: z.number(),
  })
  .strict();

export type TailscaleProbe = z.infer<typeof tailscaleProbeSchema>;

export const tailscaleFunnelStateSchema = z.enum([
  "off",
  "on",
  "verifying",
  "blocked",
]);

export type TailscaleFunnelState = z.infer<typeof tailscaleFunnelStateSchema>;

export const tailscaleFunnelSchema = z
  .object({
    state: tailscaleFunnelStateSchema,
    url: z.string().nullable(),
    port: z.number().int().min(1).max(65535).nullable(),
    message: z.string().nullable(),
    checkedAt: z.number().nullable(),
  })
  .strict();

export type TailscaleFunnel = z.infer<typeof tailscaleFunnelSchema>;

export const tailscaleStatusSchema = z
  .object({
    state: tailscaleStateSchema,
    message: z.string().nullable(),
    adminUrl: z.string().nullable(),
    cliPath: z.string().nullable(),
    canConnect: z.boolean(),
    managed: z.boolean(),
    version: z.string().nullable(),
    tailnet: z.string().nullable(),
    dnsName: z.string().nullable(),
    target: z.string(),
    serve: tailscaleServeSchema.nullable(),
    https: tailscaleProbeSchema.nullable(),
    funnel: tailscaleFunnelSchema,
    checkedAt: z.number(),
  })
  .strict();

export type TailscaleStatus = z.infer<typeof tailscaleStatusSchema>;
