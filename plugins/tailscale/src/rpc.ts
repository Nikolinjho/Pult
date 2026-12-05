import { z } from "zod";
import { defineRpcContract, type PluginRpcHandlers } from "@pult/plugin-sdk";
import { phoneQr } from "./phone-qr.js";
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
      })
      .nullable(),
  },
  connect: { input: z.null(), output: tailscaleStatusSchema },
  setup: { input: z.null(), output: tailscaleStatusSchema },
  teardown: { input: z.null(), output: tailscaleStatusSchema },
  funnelOn: { input: z.null(), output: tailscaleStatusSchema },
  funnelOff: { input: z.null(), output: tailscaleStatusSchema },
});

export interface TailscaleControls {
  status(): Promise<TailscaleStatus>;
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
    qr: async () => phoneQr(await controls.status()),
    connect: () => controls.connect(),
    setup: () => controls.setup(),
    teardown: () => controls.teardown(),
    funnelOn: () => controls.funnelOn(),
    funnelOff: () => controls.funnelOff(),
  };
}
