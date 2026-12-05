import type { Server } from "node:http";
import { createAdaptorServer } from "@hono/node-server";
import type { IngressController } from "./service.js";

type FetchHandler = Parameters<typeof createAdaptorServer>[0]["fetch"];

function listen(server: Server, port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("Remote access listener has no port"));
        return;
      }
      resolve(address.port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

export function createIngressController(args: {
  fetch: FetchHandler;
  injectWebSocket: (server: Server) => void;
  host?: string;
}): IngressController {
  const host = args.host ?? "127.0.0.1";
  let server: Server | null = null;
  return {
    async start(preferredPort) {
      if (server !== null) throw new Error("Remote access listener is running");
      const create = () => {
        const next = createAdaptorServer({ fetch: args.fetch }) as Server;
        args.injectWebSocket(next);
        return next;
      };
      let candidate = create();
      let port: number;
      try {
        port = await listen(candidate, preferredPort ?? 0, host);
      } catch (error) {
        if (preferredPort === null) throw error;
        candidate.close();
        candidate = create();
        port = await listen(candidate, 0, host);
      }
      server = candidate;
      return port;
    },
    async stop() {
      const current = server;
      server = null;
      if (current === null) return;
      await new Promise<void>((resolve) => {
        current.close(() => resolve());
        current.closeAllConnections();
      });
    },
  };
}
