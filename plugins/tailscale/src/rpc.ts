import { z } from "zod";
import { defineRpcContract, type PluginRpcHandlers } from "@pult/plugin-sdk";
import type { PhoneQr } from "./phone-qr.js";
import { tailscaleStatusSchema, type TailscaleStatus } from "./types.js";

export const tailscaleRpcContract = defineRpcContract({
  status: { input: z.null(), output: tailscaleStatusSchema },
  qr: {
    input: z.null(),
    output: z
      .object({
        url: z.string(),
        svg: z.string(),
        kind: z.enum(["public", "tailnet"]),
        linkId: z.string().nullable(),
        expiresAt: z.number().nullable(),
      })
      .nullable(),
  },
  qrState: {
    input: z.object({ linkId: z.string().min(1) }).strict(),
    output: z.object({
      status: z.enum(["waiting", "used", "expired"]),
      deviceLabel: z.string().nullable(),
    }),
  },
  connect: { input: z.null(), output: tailscaleStatusSchema },
  setup: { input: z.null(), output: tailscaleStatusSchema },
  teardown: { input: z.null(), output: tailscaleStatusSchema },
  funnelOn: { input: z.null(), output: tailscaleStatusSchema },
  funnelOff: { input: z.null(), output: tailscaleStatusSchema },
});

export interface TailscaleControls {
  status(): Promise<TailscaleStatus>;
  qr(): Promise<PhoneQr | null>;
  qrState(linkId: string): Promise<{
    status: "waiting" | "used" | "expired";
    deviceLabel: string | null;
  }>;
  connect(): Promise<TailscaleStatus>;
  setup(): Promise<TailscaleStatus>;
  teardown(): Promise<TailscaleStatus>;
  funnelOn(): Promise<TailscaleStatus>;
  funnelOff(): Promise<TailscaleStatus>;
}

export function createRpcHandlers(
  controls: TailscaleControls,
): PluginRpcHandlers<typeof tailscaleRpcContract> {
  return {
    status: () => controls.status(),
    qr: () => controls.qr(),
    qrState: ({ linkId }) => controls.qrState(linkId),
    connect: () => controls.connect(),
    setup: () => controls.setup(),
    teardown: () => controls.teardown(),
    funnelOn: () => controls.funnelOn(),
    funnelOff: () => controls.funnelOff(),
  };
}
