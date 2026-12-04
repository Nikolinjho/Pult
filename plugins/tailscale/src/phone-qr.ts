import { renderSVG } from "uqr";
import type { TailscaleStatus } from "./types.js";

export function phoneQr(status: TailscaleStatus) {
  const { serve } = status;
  if (
    status.state !== "served" ||
    !serve ||
    serve.funnel ||
    status.https?.result !== "ok"
  )
    return null;
  return { url: serve.url, svg: renderSVG(serve.url, { border: 4 }) };
}
