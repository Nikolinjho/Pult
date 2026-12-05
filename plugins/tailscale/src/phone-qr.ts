import { renderSVG } from "uqr";
import type { TailscaleStatus } from "./types.js";

export function phoneQr(status: TailscaleStatus) {
  if (status.funnel.state === "on" && status.funnel.url !== null) {
    return {
      url: status.funnel.url,
      svg: renderSVG(status.funnel.url, { border: 4 }),
      kind: "public" as const,
    };
  }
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
    kind: "tailnet" as const,
  };
}
