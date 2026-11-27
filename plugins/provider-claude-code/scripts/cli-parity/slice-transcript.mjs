import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [sourcePath, upToUuid] = process.argv.slice(2);
const lines = readFileSync(sourcePath, "utf8").split("\n").filter(Boolean);
const cut = lines.findIndex((line) => JSON.parse(line).uuid === upToUuid);
if (cut < 0) throw new Error(`entry ${upToUuid} not found`);
const sessionId = randomUUID();
const sliced = lines.slice(0, cut + 1).map((line) => {
  const entry = JSON.parse(line);
  return JSON.stringify("sessionId" in entry ? { ...entry, sessionId } : entry);
});
const target = join(dirname(sourcePath), `${sessionId}.jsonl`);
writeFileSync(target, `${sliced.join("\n")}\n`, { mode: 0o600, flag: "wx" });
process.stdout.write(`${JSON.stringify({ sessionId, target, keptEntries: sliced.length, droppedEntries: lines.length - sliced.length })}\n`);
