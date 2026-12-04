import { experimental_spawnHostProcess as spawnHostProcess } from "@pult/plugin-sdk/process";
import type { IncomingMessage } from "node:http";
import { get } from "node:https";
import { Duplex } from "node:stream";
import { connect } from "node:tls";

export async function fetchManagedHealth(
  cliPath: string,
  socketPath: string,
  address: string,
  signal: AbortSignal,
): Promise<Response> {
  const url = new URL(address);
  signal.throwIfAborted();
  const child = spawnHostProcess(
    cliPath,
    ["--socket", socketPath, "nc", url.hostname, url.port || "443"],
    { stdio: "pipe" },
  );
  child.stderr.resume();
  const tunnel = Duplex.from({ readable: child.stdout, writable: child.stdin });
  const tls = connect({
    socket: tunnel,
    servername: url.hostname,
    rejectUnauthorized: true,
  });
  child.once("error", (error) => tunnel.destroy(error));
  tunnel.on("error", (error) => tls.destroy(error));
  try {
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      get(url, { signal, createConnection: () => tls }, resolve).on(
        "error",
        reject,
      );
    });
    const status = response.statusCode ?? 502;
    if (status !== 200) return new Response(null, { status });
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > 64 * 1024) throw new Error("Health response is too large");
      chunks.push(chunk);
    }
    return new Response(Buffer.concat(chunks).toString("utf8"), { status });
  } finally {
    tls.destroy();
    tunnel.destroy();
    child.kill();
  }
}
