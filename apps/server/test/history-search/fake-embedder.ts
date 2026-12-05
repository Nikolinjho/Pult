const CONCEPTS: readonly (readonly string[])[] = [
  ["sticky", "stuck", "pinned", "pin", "stick", "fixed"],
  ["header", "topbar", "navbar", "bar", "heading"],
  ["database", "sqlite", "migration", "schema", "table"],
  ["deploy", "release", "ship", "rollout", "publish"],
  ["scroll", "scrolling", "scrolled"],
];

export const FAKE_EMBEDDING_DIMS = CONCEPTS.length + 1;

export function fakeEmbed(text: string): number[] {
  const vector = new Array<number>(FAKE_EMBEDDING_DIMS).fill(0);
  vector[CONCEPTS.length] = 0.05;
  for (const word of text.toLowerCase().match(/[a-z]+/gu) ?? []) {
    CONCEPTS.forEach((words, index) => {
      if (words.includes(word)) vector[index] = (vector[index] ?? 0) + 1;
    });
  }
  return vector;
}

export async function fakeEmbedAll(
  texts: readonly string[],
): Promise<number[][]> {
  return texts.map(fakeEmbed);
}
