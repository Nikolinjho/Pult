import { createHash } from "node:crypto";

export const CHUNK_TARGET_CHARS = 900;
export const CHUNK_OVERLAP_CHARS = 120;
export const CHUNK_MIN_CHARS = 3;
export const CHUNKS_PER_MESSAGE_MAX = 8;

export interface MessageChunk {
  index: number;
  text: string;
  hash: string;
}

const BREAKS: readonly RegExp[] = [/\n\s*\n/gu, /\n/gu, /[.!?…](?=\s)/gu, /\s/gu];

function normalize(text: string): string {
  return text
    .replace(/\r\n?/gu, "\n")
    .replace(/[ \t]+/gu, " ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

function breakBefore(text: string, start: number, limit: number): number {
  const floor = start + Math.floor((limit - start) / 2);
  for (const pattern of BREAKS) {
    let best = -1;
    pattern.lastIndex = floor;
    for (
      let match = pattern.exec(text);
      match !== null && match.index < limit;
      match = pattern.exec(text)
    ) {
      best = match.index + match[0].length;
    }
    if (best > floor) return best;
  }
  return limit;
}

export function hashChunkText(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 32);
}

export function chunkMessageText(raw: string): MessageChunk[] {
  const text = normalize(raw);
  if (text.replace(/\s/gu, "").length < CHUNK_MIN_CHARS) return [];
  const pieces: string[] = [];
  let start = 0;
  while (start < text.length && pieces.length < CHUNKS_PER_MESSAGE_MAX) {
    if (text.length - start <= CHUNK_TARGET_CHARS) {
      pieces.push(text.slice(start));
      break;
    }
    const end = breakBefore(text, start, start + CHUNK_TARGET_CHARS);
    pieces.push(text.slice(start, end));
    const next = Math.max(end - CHUNK_OVERLAP_CHARS, start + 1);
    const wordStart = text.slice(next, end).search(/\s\S/u);
    start = wordStart === -1 ? end : next + wordStart + 1;
  }
  return pieces
    .map((piece) => piece.trim())
    .filter((piece) => piece.length > 0)
    .map((piece, index) => ({ index, text: piece, hash: hashChunkText(piece) }));
}
