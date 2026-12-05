import { getAiServiceSelections } from "@pult/db";
import type { LoggedWorkSessionDeps } from "../../types.js";
import {
  aiServiceKey,
  type AiServiceRegistration,
} from "../ai/ai-service-registry.js";
import { AI_TASK_TIMEOUT_MS, aiTaskServices } from "../ai/ai-tasks.js";

export const EMBED_BATCH_MAX = 32;
export const EMBEDDING_DIMS_MAX = 8192;

type EmbeddingDeps = Pick<LoggedWorkSessionDeps, "aiServices" | "db">;

export type EmbeddingServiceResolution =
  | { kind: "off"; message: string }
  | { kind: "unavailable"; message: string }
  | { kind: "ready"; service: AiServiceRegistration; modelKey: string };

export function embeddingModelKey(service: AiServiceRegistration): string {
  return `${service.pluginId}/${service.id}`;
}

export async function resolveEmbeddingService(
  deps: EmbeddingDeps,
): Promise<EmbeddingServiceResolution> {
  const selection = getAiServiceSelections(deps.db)["history-search"];
  if (selection.mode === "off") {
    return {
      kind: "off",
      message: "History search is turned off in Settings → AI services",
    };
  }
  const services = aiTaskServices(deps, "history-search", selection);
  if (services.length === 0) {
    return {
      kind: "unavailable",
      message:
        selection.mode === "service"
          ? `The selected AI service "${selection.serviceId}" is not loaded`
          : "No AI service can embed text. Add one in Settings → AI services",
    };
  }
  let message = "No embedding service is ready";
  for (const service of services) {
    const status = await deps.aiServices.status(aiServiceKey(service));
    if (status.ready) {
      return { kind: "ready", service, modelKey: embeddingModelKey(service) };
    }
    message = `${service.displayName}: ${status.message}`;
  }
  return { kind: "unavailable", message };
}

export function normalizeEmbedding(values: unknown): Float32Array | null {
  if (!Array.isArray(values)) return null;
  if (values.length === 0 || values.length > EMBEDDING_DIMS_MAX) return null;
  const vector = new Float32Array(values.length);
  let norm = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value: unknown = values[index];
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    vector[index] = value;
    norm += value * value;
  }
  if (norm === 0) return null;
  const scale = 1 / Math.sqrt(norm);
  for (let index = 0; index < vector.length; index += 1) {
    vector[index] = (vector[index] ?? 0) * scale;
  }
  return vector;
}

export function vectorToBuffer(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function bufferToVector(buffer: Buffer): Float32Array {
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  return new Float32Array(copy.buffer);
}

export function dotProduct(left: Float32Array, right: Float32Array): number {
  const length = Math.min(left.length, right.length);
  let sum = 0;
  for (let index = 0; index < length; index += 1) {
    sum += (left[index] ?? 0) * (right[index] ?? 0);
  }
  return sum;
}

export async function embedWithService(
  service: AiServiceRegistration,
  texts: readonly string[],
  args: { purpose: "document" | "query"; signal?: AbortSignal },
): Promise<Float32Array[]> {
  const embed = service.embed;
  if (embed === null) {
    throw new Error(`${service.displayName} does not embed text`);
  }
  const vectors: Float32Array[] = [];
  for (let start = 0; start < texts.length; start += EMBED_BATCH_MAX) {
    const batch = texts.slice(start, start + EMBED_BATCH_MAX);
    const timeout = AbortSignal.timeout(AI_TASK_TIMEOUT_MS["history-search"]);
    const signal =
      args.signal === undefined
        ? timeout
        : AbortSignal.any([args.signal, timeout]);
    const raw: unknown = await new Promise<unknown>((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const onAbort = (): void => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      Promise.resolve()
        .then(() => embed(batch, { signal, purpose: args.purpose }))
        .then(resolve, reject)
        .finally(() => signal.removeEventListener("abort", onAbort));
    }).catch((error: unknown) => {
      if (timeout.aborted) {
        throw new Error(`${service.displayName} timed out`);
      }
      throw error;
    });
    if (!Array.isArray(raw) || raw.length !== batch.length) {
      throw new Error(
        `${service.displayName} returned ${Array.isArray(raw) ? raw.length : "no"} vectors for ${batch.length} texts`,
      );
    }
    for (const values of raw) {
      const vector = normalizeEmbedding(values);
      if (vector === null) {
        throw new Error(`${service.displayName} returned an invalid vector`);
      }
      const first = vectors[0];
      if (first !== undefined && first.length !== vector.length) {
        throw new Error(
          `${service.displayName} returned vectors of different lengths`,
        );
      }
      vectors.push(vector);
    }
  }
  return vectors;
}
