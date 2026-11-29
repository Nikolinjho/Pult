import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { LEGACY_REGISTRY_SKILL_PROVENANCE_FILE_NAME } from "@pult/config/legacy-names";

export const REGISTRY_SKILL_PROVENANCE_FILE_NAME = ".pult-registry-skill.json";
export const REGISTRY_SKILL_PROVENANCE_FILE_NAMES: readonly string[] = [
  REGISTRY_SKILL_PROVENANCE_FILE_NAME,
  LEGACY_REGISTRY_SKILL_PROVENANCE_FILE_NAME,
];

const registrySkillProvenanceSchema = z
  .object({
    version: z.literal(1),
    registrySkillId: z.string().min(1),
  })
  .strict();

export async function writeRegistrySkillProvenance(args: {
  registrySkillId: string;
  skillDirectoryPath: string;
}): Promise<void> {
  const filePath = path.join(
    args.skillDirectoryPath,
    REGISTRY_SKILL_PROVENANCE_FILE_NAME,
  );
  await fs.writeFile(
    filePath,
    `${JSON.stringify({ version: 1, registrySkillId: args.registrySkillId })}\n`,
    { encoding: "utf8", flag: "wx", mode: 0o444 },
  );
}

function readProvenanceFile(filePath: string): string | null {
  try {
    const parsed = registrySkillProvenanceSchema.safeParse(
      JSON.parse(readFileSync(filePath, "utf8")),
    );
    return parsed.success ? parsed.data.registrySkillId : null;
  } catch {
    return null;
  }
}

export function readRegistrySkillProvenance(
  skillDirectoryPath: string,
): string | null {
  for (const fileName of REGISTRY_SKILL_PROVENANCE_FILE_NAMES) {
    const registrySkillId = readProvenanceFile(
      path.join(skillDirectoryPath, fileName),
    );
    if (registrySkillId !== null) return registrySkillId;
  }
  return null;
}
