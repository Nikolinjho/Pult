import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";

const packageMetadata = z
  .object({
    homepage: z.string(),
    bugs: z.object({ url: z.string() }),
    repository: z.object({ url: z.string() }),
  })
  .parse(
    JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")),
  );

it("homepage и bugs ведут в тот же репозиторий, что и repository", () => {
  const repositoryUrl = packageMetadata.repository.url
    .replace(/^git\+/u, "")
    .replace(/\.git$/u, "");

  expect(repositoryUrl).toBe("https://github.com/Nikolinjho/Pult");
  expect(packageMetadata.homepage).toBe(`${repositoryUrl}#readme`);
  expect(packageMetadata.bugs.url).toBe(`${repositoryUrl}/issues`);
});
