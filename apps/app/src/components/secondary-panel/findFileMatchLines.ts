export function findFileMatchLines(contents: string, query: string): number[] {
  if (query.length === 0) return [];
  const needle = query.toLowerCase();
  const matches: number[] = [];
  let lineNumber = 0;
  for (const line of contents.split("\n")) {
    lineNumber += 1;
    const text = line.toLowerCase();
    let index = text.indexOf(needle);
    while (index !== -1) {
      matches.push(lineNumber);
      index = text.indexOf(needle, index + needle.length);
    }
  }
  return matches;
}
