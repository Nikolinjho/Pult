import { renderSVG } from "uqr";
import type { RemoteAccessGate } from "./tailscale.js";
import type { TailscaleStatus } from "./types.js";

export interface PhoneQr {
  url: string;
  svg: string;
  kind: "public" | "tailnet";
  linkId: string | null;
  expiresAt: number | null;
}

export function tailnetQr(status: TailscaleStatus): PhoneQr | null {
  const { serve } = status;
  if (
    status.state !== "served" ||
    !serve ||
    serve.funnel ||
    status.https?.result !== "ok"
  )
    return null;
  return {
    url: serve.url,
    svg: renderSVG(serve.url, { border: 4 }),
    kind: "tailnet",
    linkId: null,
    expiresAt: null,
  };
}

export async function phoneQr(
  status: TailscaleStatus,
  gate: Pick<RemoteAccessGate, "createSignInLink">,
): Promise<PhoneQr | null> {
  if (status.funnel.state !== "on") return tailnetQr(status);
  const link = await gate.createSignInLink();
  return {
    url: link.url,
    svg: renderSVG(link.url, { border: 4 }),
    kind: "public",
    linkId: link.id,
    expiresAt: link.expiresAt,
  };
}
