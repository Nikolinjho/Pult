import { request as httpRequest } from "node:http";

export const GATE_HEADER = "x-pult-gate";

export type GateProbe =
  | { result: "gated" }
  | { result: "exposed"; detail: string }
  | { result: "unreachable"; detail: string };

function classify(
  status: number,
  gateHeader: string | null,
  gateId: string,
): GateProbe {
  if (status === 401 && gateHeader === gateId) return { result: "gated" };
  return {
    result: "exposed",
    detail:
      status === 401
        ? "answered 401 without this Pult's sign-in gate"
        : `answered HTTP ${status} without asking to sign in`,
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function probePublicGate(
  fetchImpl: typeof fetch,
  url: string,
  gateId: string,
  timeoutMs: number,
): Promise<GateProbe> {
  let response: Response;
  try {
    response = await fetchImpl(`${url}/health`, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
  } catch (error) {
    return { result: "unreachable", detail: errorText(error) };
  }
  await response.body?.cancel().catch(() => undefined);
  return classify(response.status, response.headers.get(GATE_HEADER), gateId);
}

export function probeIngressGate(
  ingressUrl: string,
  host: string,
  gateId: string,
  timeoutMs: number,
): Promise<GateProbe> {
  return new Promise((resolve) => {
    const req = httpRequest(
      `${ingressUrl}/health`,
      {
        headers: { host, accept: "application/json" },
        timeout: timeoutMs,
      },
      (response) => {
        response.resume();
        const header = response.headers[GATE_HEADER];
        resolve(
          classify(
            response.statusCode ?? 0,
            typeof header === "string" ? header : null,
            gateId,
          ),
        );
      },
    );
    req.once("timeout", () => {
      req.destroy();
      resolve({ result: "unreachable", detail: "timed out" });
    });
    req.once("error", (error) =>
      resolve({ result: "unreachable", detail: errorText(error) }),
    );
    req.end();
  });
}
