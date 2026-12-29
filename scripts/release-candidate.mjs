import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const STABLE_VERSION = /^(\d+)\.(\d+)\.\d+$/u;
const ANSI = /\u001b\[[0-9;]*m/gu;
const UNSHIPPED_PATHS = [
  /^(?:docs|\.github|\.agents|\.claude|tests|apps\/mobile|apps\/demo-server)\//u,
  /^[^/]+\.md$/u,
  /(?:^|\/)README\.md$/u,
  /(?:^|\/)(?:test|__tests__|\.ladle)\//u,
  /\.(?:test|stories)\.[a-z]+$/u,
];

function candidateNumbers(target, tags) {
  const prefix = `v${target}-rc.`;
  return tags
    .filter((tag) => tag.startsWith(prefix))
    .map((tag) => tag.slice(prefix.length))
    .filter((number) => /^[1-9]\d*$/u.test(number))
    .map(Number);
}

export function planCandidate({ version, tags }) {
  const match = STABLE_VERSION.exec(version);
  if (match === null)
    throw new Error(
      `Release candidates need a stable base version, got ${version}.`,
    );
  const target = `${match[1]}.${Number(match[2]) + 1}.0`;
  const last = Math.max(0, ...candidateNumbers(target, tags));
  const previous = last > 0 ? `v${target}-rc.${last}` : `v${version}`;
  return {
    version: `${target}-rc.${last + 1}`,
    previousTag: tags.includes(previous) ? previous : null,
  };
}

export function isShippedPath(path) {
  return !UNSHIPPED_PATHS.some((pattern) => pattern.test(path));
}

export function unreleasedNotes(changelog) {
  const start = /^## Unreleased[ \t]*$/mu.exec(changelog);
  if (start === null)
    throw new Error("CHANGELOG.md has no Unreleased section.");
  const rest = changelog.slice(start.index + start[0].length);
  const end = /^## /mu.exec(rest);
  return rest.slice(0, end?.index).trim();
}

export function candidateNotes({ version, sha, changelog, repository }) {
  const stable = version.replace(/-rc\.\d+$/u, "");
  return `Это сборка для проверки. В ней всё, что войдёт в Pult ${stable}. Она собрана автоматически из коммита [${sha.slice(0, 8)}](https://github.com/${repository}/commit/${sha}).

Чтобы получать такие сборки, открой обновления Pult внизу панели тредов и включи «Получать RC». Перед установкой Pult сохранит копию базы.

## Что нового

${unreleasedNotes(changelog).replace(/^### /gmu, "#### ")}
`;
}

export function readTestLog(text) {
  const failures = new Set();
  const failedTasks = new Set();
  let finished = false;
  for (const line of text.replace(ANSI, "").split("\n")) {
    const failure = /^(\S+?):test:\s+FAIL\s+(.+)$/u.exec(line);
    if (failure) {
      const file = failure[2].search(/(?:^|\s)[^\s>]+\.[cm]?[jt]sx?(?:\s|$)/u);
      failures.add(
        `${failure[1]} ${failure[2].slice(Math.max(0, file)).trim()}`,
      );
    }
    if (/^\s*Tasks:\s+\d+ successful/u.test(line)) finished = true;
    const summary = /^\s*Failed:\s+(.+)$/u.exec(line);
    if (summary)
      for (const task of summary[1].split(","))
        failedTasks.add(task.trim().replace(/#test$/u, ""));
  }
  for (const task of failedTasks)
    if (![...failures].some((failure) => failure.startsWith(`${task} `)))
      failures.add(`${task} failed without a named test`);
  if (!finished) failures.add("Turbo did not finish");
  return failures;
}

export function unexpectedFailures(logs, known) {
  const allowed = new Set(known);
  const [first, ...reruns] = logs.map(readTestLog);
  return [...first]
    .filter(
      (failure) =>
        !allowed.has(failure) && reruns.every((rerun) => rerun.has(failure)),
    )
    .sort();
}

export function annotation(level, message) {
  const escaped = message
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
  return `::${level} title=Release candidate tests::${escaped}`;
}

function git(...args) {
  return execFileSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\n")
    .filter(Boolean);
}

function readRepositoryFile(path) {
  return readFileSync(resolve(repoRoot, path), "utf8");
}

function plan() {
  const { version, previousTag } = planCandidate({
    version: JSON.parse(readRepositoryFile("packages/pult-app/package.json"))
      .version,
    tags: git("tag", "--list", "v*"),
  });
  const notes = unreleasedNotes(readRepositoryFile("CHANGELOG.md"));
  const shipped =
    previousTag === null ||
    git("diff", "--name-only", previousTag, "HEAD").some(isShippedPath);
  const reason =
    notes === ""
      ? "The Unreleased section is empty."
      : shipped
        ? null
        : `No shipped files changed since ${previousTag}.`;
  console.log(reason ?? `Next release candidate: ${version}`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${reason === null ? version : ""}\n`,
    );
}

function checkTests(paths) {
  const unexpected = unexpectedFailures(
    paths.map((path) => readFileSync(path, "utf8")),
    JSON.parse(readRepositoryFile("scripts/known-test-failures.json")),
  );
  if (unexpected.length === 0) {
    console.log("No new test failures.");
    return;
  }
  const report = `New test failures:\n${unexpected.join("\n")}`;
  console.error(report);
  if (process.env.GITHUB_ACTIONS)
    console.log(annotation(paths.length > 1 ? "error" : "warning", report));
  process.exitCode = 1;
}

if (resolve(process.argv[1] ?? "") === scriptPath) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "plan" && args.length === 0) plan();
  else if (command === "check-tests" && args.length > 0) checkTests(args);
  else if (command === "notes" && args.length === 3)
    process.stdout.write(
      candidateNotes({
        version: args[0],
        sha: args[1],
        repository: args[2],
        changelog: readRepositoryFile("CHANGELOG.md"),
      }),
    );
  else {
    console.error(
      "Usage: node scripts/release-candidate.mjs plan | check-tests <log> [rerun-log] | notes <version> <sha> <owner/repo>",
    );
    process.exitCode = 1;
  }
}
