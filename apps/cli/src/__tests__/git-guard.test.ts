import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { GitGuardDecision, GitGuardRequest } from "@pult/domain";
import { PultHttpError } from "@pult/sdk";
import { runGitGuard } from "../commands/git-guard.js";
import type { PushQueueClient } from "../commands/push-queue.js";

const roots: string[] = [];
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "Pult Tests",
  GIT_AUTHOR_EMAIL: "pult@example.com",
  GIT_COMMITTER_NAME: "Pult Tests",
  GIT_COMMITTER_EMAIL: "pult@example.com",
};

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

function git(cwd: string, args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: gitEnv, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

async function setupRepo() {
  const root = realpathSync(
    await mkdtemp(path.join(tmpdir(), "pult-guard-cli-")),
  );
  roots.push(root);
  const upstream = path.join(root, "upstream");
  const checkout = path.join(root, "checkout");
  spawnSync("git", ["init", "-q", "-b", "main", upstream], { env: gitEnv });
  await writeFile(path.join(upstream, "README.md"), "hello\n");
  git(upstream, ["add", "README.md"]);
  git(upstream, ["commit", "-q", "-m", "init"]);
  git(root, ["clone", "-q", upstream, checkout]);
  await writeFile(path.join(checkout, "total.ts"), "export const total = 1;\n");
  git(checkout, ["add", "total.ts"]);
  return { root, upstream, checkout };
}

const freeQueue: PushQueueClient = {
  claim: async () => ({ status: "granted" }),
  release: async () => {},
  sleep: async () => {},
  now: () => 0,
};

function guard(
  checkout: string,
  argv: string[],
  decision: GitGuardDecision | Error,
  realPath: (target: string) => string | null = () => null,
  temporaryDirectories: string[] = [],
  queue: PushQueueClient = freeQueue,
) {
  const requests: GitGuardRequest[] = [];
  const messages: string[] = [];
  const run = runGitGuard({
    argv,
    cwd: checkout,
    env: { PULT_THREAD_ID: "thr_alpha" },
    decide: async (request) => {
      requests.push(request);
      if (decision instanceof Error) throw decision;
      return decision;
    },
    runGit: async (args, cwd) =>
      spawnSync("git", args, { cwd, env: gitEnv, stdio: "ignore" }).status ?? 1,
    readGit: (args, cwd) => {
      const result = spawnSync("git", args, {
        cwd,
        env: gitEnv,
        encoding: "utf8",
      });
      const output = result.stdout.trim();
      return result.status === 0 && output.length > 0 ? output : null;
    },
    realPath,
    isExecutable: (target) => existsSync(target),
    openPushQueue: () => queue,
    temporaryDirectories,
    stderr: (message) => messages.push(message),
  });
  return { run, requests, messages };
}

describe("runGitGuard", () => {
  it("создаёт ветку и коммитит туда, не трогая main", async () => {
    const { checkout } = await setupRepo();
    const mainBefore = git(checkout, ["rev-parse", "main"]);
    const { run, requests } = guard(
      checkout,
      ["commit", "-q", "-m", "fix(cart): round totals once"],
      { decision: "branch", branchName: "fix/round-totals-once" },
    );
    await expect(run).resolves.toBe(0);
    expect(requests).toEqual([
      expect.objectContaining({
        operation: "commit",
        currentBranch: "main",
        defaultBranch: "main",
        subject: "fix(cart): round totals once",
      }),
    ]);
    expect(git(checkout, ["branch", "--show-current"])).toBe(
      "fix/round-totals-once",
    );
    expect(git(checkout, ["rev-parse", "main"])).toBe(mainBefore);
    expect(git(checkout, ["log", "-1", "--format=%s"])).toBe(
      "fix(cart): round totals once",
    );
  });

  it("добавляет суффикс, если ветка уже есть", async () => {
    const { checkout } = await setupRepo();
    git(checkout, ["branch", "fix/round-totals-once"]);
    const { run } = guard(checkout, ["commit", "-q", "-m", "x"], {
      decision: "branch",
      branchName: "fix/round-totals-once",
    });
    await expect(run).resolves.toBe(0);
    expect(git(checkout, ["branch", "--show-current"])).toBe(
      "fix/round-totals-once-2",
    );
  });

  it("при отмене ничего не коммитит и возвращает ошибку", async () => {
    const { checkout } = await setupRepo();
    const before = git(checkout, ["rev-parse", "HEAD"]);
    const { run, messages } = guard(checkout, ["commit", "-q", "-m", "x"], {
      decision: "cancel",
      reason: "The user canceled the commit to main.",
    });
    await expect(run).resolves.toBe(1);
    expect(git(checkout, ["rev-parse", "HEAD"])).toBe(before);
    expect(git(checkout, ["diff", "--cached", "--name-only"])).toBe("total.ts");
    expect(messages).toEqual(["pult: The user canceled the commit to main."]);
  });

  it("при разрешении коммитит в main", async () => {
    const { checkout } = await setupRepo();
    const { run } = guard(checkout, ["commit", "-q", "-m", "x"], {
      decision: "allow",
    });
    await expect(run).resolves.toBe(0);
    expect(git(checkout, ["branch", "--show-current"])).toBe("main");
    expect(git(checkout, ["log", "-1", "--format=%s"])).toBe("x");
  });

  it("не спрашивает про коммит на рабочей ветке и про --help", async () => {
    const { checkout } = await setupRepo();
    git(checkout, ["switch", "-q", "-c", "feat/cart"]);
    const feature = guard(checkout, ["commit", "-q", "-m", "x"], {
      decision: "cancel",
      reason: "unexpected",
    });
    await expect(feature.run).resolves.toBe(0);
    expect(feature.requests).toEqual([]);

    git(checkout, ["switch", "-q", "main"]);
    const help = guard(checkout, ["commit", "--help"], {
      decision: "cancel",
      reason: "unexpected",
    });
    await help.run;
    expect(help.requests).toEqual([]);
  });

  it("пушит новую ветку вместо main", async () => {
    const { upstream, checkout } = await setupRepo();
    git(checkout, ["commit", "-q", "-m", "local"]);
    const upstreamMain = git(upstream, ["rev-parse", "main"]);
    const { run, requests } = guard(checkout, ["push", "origin", "main"], {
      decision: "branch",
      branchName: "chore/local",
    });
    await expect(run).resolves.toBe(0);
    expect(requests[0]).toMatchObject({ operation: "push", subject: "local" });
    expect(git(upstream, ["rev-parse", "main"])).toBe(upstreamMain);
    expect(git(upstream, ["log", "-1", "--format=%s", "chore/local"])).toBe(
      "local",
    );
  });

  it("выполняет git как есть и пишет одну строку, если сервер недоступен", async () => {
    const { checkout } = await setupRepo();
    const { run, messages } = guard(
      checkout,
      ["commit", "-q", "-m", "x"],
      new Error("connect ECONNREFUSED"),
    );
    await expect(run).resolves.toBe(0);
    expect(git(checkout, ["log", "-1", "--format=%s"])).toBe("x");
    expect(messages).toEqual([
      "pult: the default-branch guard is unreachable; running git as requested.",
    ]);
  });

  it.each([
    ["плагин Git не запущен", 503, null],
    ["плагина Git нет", 404, null],
    ["у плагина нет метода commitGuard", 404, "unknown_method"],
  ])("считает недоступностью случай «%s»", async (_label, status, code) => {
    const { checkout } = await setupRepo();
    const { run, messages } = guard(
      checkout,
      ["commit", "-q", "-m", "x"],
      new PultHttpError({ body: null, code, message: "unavailable", status }),
    );
    await expect(run).resolves.toBe(0);
    expect(messages[0]).toContain("guard is unreachable");
  });

  it("не коммитит, если сервер ответил ошибкой", async () => {
    const { checkout } = await setupRepo();
    const before = git(checkout, ["rev-parse", "HEAD"]);
    const { run, messages } = guard(
      checkout,
      ["commit", "-q", "-m", "x"],
      new PultHttpError({
        body: null,
        code: "handler_error",
        message: "settings are unreadable",
        status: 500,
      }),
    );
    await expect(run).resolves.toBe(1);
    expect(git(checkout, ["rev-parse", "HEAD"])).toBe(before);
    expect(messages).toEqual([
      "pult: the default-branch guard failed (HTTP 500: settings are unreadable); nothing was run.",
    ]);
  });

  it("передаёт пути основного и связанных ворктри для коммита из ворктри", async () => {
    const { root, checkout } = await setupRepo();
    git(checkout, ["commit", "-q", "-m", "base"]);
    git(checkout, ["switch", "-q", "-c", "feat/cart"]);
    const linked = path.join(root, "linked");
    git(checkout, ["worktree", "add", "-q", linked, "main"]);
    await writeFile(path.join(linked, "extra.ts"), "export {};\n");
    git(linked, ["add", "extra.ts"]);
    const { run, requests } = guard(linked, ["commit", "-q", "-m", "x"], {
      decision: "cancel",
      reason: "stop",
    });
    await expect(run).resolves.toBe(1);
    expect(requests).toEqual([
      expect.objectContaining({
        cwd: linked,
        currentBranch: "main",
        worktreePaths: [checkout, linked],
      }),
    ]);
  });

  it("определяет репозиторий по -C, а не по каталогу, откуда запущен git", async () => {
    const { root, checkout } = await setupRepo();
    const elsewhere = path.join(root, "elsewhere");
    spawnSync("git", ["init", "-q", "-b", "trunk", elsewhere], { env: gitEnv });
    const { run, requests } = guard(
      elsewhere,
      ["-C", checkout, "commit", "-q", "-m", "x"],
      { decision: "cancel", reason: "stop" },
    );
    await expect(run).resolves.toBe(1);
    expect(requests).toEqual([
      expect.objectContaining({
        cwd: checkout,
        defaultBranch: "main",
        worktreePaths: [checkout],
      }),
    ]);
  });

  async function temporaryFlag(
    checkout: string,
    argv: string[],
    temporaryDirectories: string[],
  ) {
    const { run, requests } = guard(
      checkout,
      argv,
      { decision: "cancel", reason: "stop" },
      undefined,
      temporaryDirectories,
    );
    await expect(run).resolves.toBe(1);
    return requests[0]?.temporary;
  }

  it("помечает временным репозиторий внутри временного каталога", async () => {
    const { root, checkout } = await setupRepo();
    const commit = ["commit", "-q", "-m", "x"];
    await expect(temporaryFlag(checkout, commit, [root])).resolves.toBe(true);
    await expect(
      temporaryFlag(checkout, commit, [path.join(root, "check")]),
    ).resolves.toBe(false);
    await expect(temporaryFlag(checkout, commit, ["/"])).resolves.toBe(false);
  });

  it("не считает временным ворктри, если основной репозиторий вне временного каталога", async () => {
    const { root, checkout } = await setupRepo();
    git(checkout, ["commit", "-q", "-m", "base"]);
    git(checkout, ["switch", "-q", "-c", "feat/cart"]);
    const scratch = path.join(root, "scratch");
    const linked = path.join(scratch, "linked");
    git(checkout, ["worktree", "add", "-q", linked, "main"]);
    await expect(
      temporaryFlag(linked, ["commit", "--allow-empty", "-m", "x"], [scratch]),
    ).resolves.toBe(false);
  });

  it.each([
    ["локальный временный", null, true],
    ["HTTPS", "https://git.example.com/shop/storefront.git", false],
    ["SSH", "git@git.example.com:shop/storefront.git", false],
    ["локальный вне временного каталога", "/work/storefront", false],
  ])("при push учитывает адрес: %s", async (_label, url, expected) => {
    const { root, checkout } = await setupRepo();
    if (url !== null) git(checkout, ["remote", "set-url", "origin", url]);
    await expect(
      temporaryFlag(checkout, ["push", "origin", "main"], [root]),
    ).resolves.toBe(expected);
    await expect(temporaryFlag(checkout, ["push"], [root])).resolves.toBe(
      expected,
    );
  });

  it("проверяет адрес, указанный прямо в команде push", async () => {
    const { root, upstream, checkout } = await setupRepo();
    await expect(
      temporaryFlag(checkout, ["push", upstream, "main"], [root]),
    ).resolves.toBe(true);
    await expect(
      temporaryFlag(
        checkout,
        ["push", "https://git.example.com/shop/storefront.git", "main"],
        [root],
      ),
    ).resolves.toBe(false);
  });

  it("добавляет реальные пути к путям из git", async () => {
    const { checkout } = await setupRepo();
    const { run, requests } = guard(
      checkout,
      ["commit", "-q", "-m", "x"],
      { decision: "cancel", reason: "stop" },
      (target) => `/real${target}`,
    );
    await run;
    expect(requests[0]?.worktreePaths).toEqual([checkout, `/real${checkout}`]);
  });
});

describe("очередь push", () => {
  async function setupHookedRepo() {
    const repo = await setupRepo();
    git(repo.checkout, ["switch", "-q", "-c", "feat/cart"]);
    git(repo.checkout, ["commit", "-q", "-m", "feat: add cart"]);
    const hookLog = path.join(repo.root, "hook.log");
    await writeFile(
      path.join(repo.checkout, ".git", "hooks", "pre-push"),
      `#!/bin/sh\necho run >> "${hookLog}"\n`,
      { mode: 0o755 },
    );
    const hookRuns = () =>
      existsSync(hookLog)
        ? readFileSync(hookLog, "utf8").trim().split("\n").length
        : 0;
    return { ...repo, hookRuns };
  }

  function scriptedQueue(
    claims: Array<Awaited<ReturnType<PushQueueClient["claim"]>> | Error>,
  ) {
    const log: string[] = [];
    const queue: PushQueueClient = {
      claim: async ({ holding }) => {
        if (holding) return { status: "granted" };
        log.push("claim");
        const next = claims.length > 1 ? claims.shift()! : claims[0]!;
        if (next instanceof Error) throw next;
        return next;
      },
      release: async () => {
        log.push("release");
      },
      sleep: (_milliseconds, signal) =>
        signal === undefined
          ? Promise.resolve()
          : new Promise((resolve) => {
              if (signal.aborted) resolve();
              else signal.addEventListener("abort", () => resolve());
            }),
      now: () => 0,
    };
    return { queue, log };
  }

  const waiting = {
    status: "waiting" as const,
    ahead: 0,
    running: ["Каталог"],
  };
  const push = ["push", "-q", "origin", "feat/cart"];
  const run = (checkout: string, argv: string[], queue: PushQueueClient) =>
    guard(checkout, argv, { decision: "allow" }, undefined, [], queue);

  it("ждёт места, один раз сообщает об ожидании и освобождает место", async () => {
    const { checkout, upstream, hookRuns } = await setupHookedRepo();
    const { queue, log } = scriptedQueue([
      waiting,
      waiting,
      { status: "granted" },
    ]);
    const result = run(checkout, push, queue);
    await expect(result.run).resolves.toBe(0);
    expect(log).toEqual(["claim", "claim", "claim", "release"]);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toContain('"Каталог"');
    expect(hookRuns()).toBe(1);
    expect(git(upstream, ["rev-parse", "feat/cart"])).toBe(
      git(checkout, ["rev-parse", "HEAD"]),
    );
  });

  it("после ожидания не гоняет hook, если коммиты уже отправлены", async () => {
    const { checkout, hookRuns } = await setupHookedRepo();
    git(checkout, push);
    expect(hookRuns()).toBe(1);
    const { queue, log } = scriptedQueue([waiting, { status: "granted" }]);
    const result = run(checkout, push, queue);
    await expect(result.run).resolves.toBe(0);
    expect(hookRuns()).toBe(1);
    expect(log.at(-1)).toBe("release");
    expect(result.messages.at(-1)).toContain("skipped the pre-push hook");
  });

  it("не занимает очередь без hook и с --no-verify", async () => {
    const { checkout, hookRuns } = await setupHookedRepo();
    const { queue, log } = scriptedQueue([waiting]);
    await expect(
      run(checkout, [...push, "--no-verify"], queue).run,
    ).resolves.toBe(0);
    await rm(path.join(checkout, ".git", "hooks", "pre-push"));
    await expect(run(checkout, push, queue).run).resolves.toBe(0);
    expect(log).toEqual([]);
    expect(hookRuns()).toBe(0);
  });

  it("переживает разовый сбой связи и продолжает ждать", async () => {
    const { checkout } = await setupHookedRepo();
    const { queue, log } = scriptedQueue([
      new Error("timeout"),
      waiting,
      { status: "granted" },
    ]);
    await expect(run(checkout, push, queue).run).resolves.toBe(0);
    expect(log).toEqual(["claim", "claim", "claim", "release"]);
  });

  it("отправляет без очереди, когда плагин выключен или сервер недоступен", async () => {
    const { checkout, hookRuns } = await setupHookedRepo();
    const disabled = scriptedQueue([null]);
    await expect(run(checkout, push, disabled.queue).run).resolves.toBe(0);
    const offline = scriptedQueue([new Error("offline")]);
    const result = run(checkout, push, offline.queue);
    await expect(result.run).resolves.toBe(0);
    expect(offline.log).toHaveLength(5);
    expect(result.messages.at(-1)).toContain("unreachable");
    expect(hookRuns()).toBe(2);
  });

  it("возвращает код ошибки упавшего hook и освобождает место", async () => {
    const { checkout } = await setupHookedRepo();
    await writeFile(
      path.join(checkout, ".git", "hooks", "pre-push"),
      "#!/bin/sh\nexit 1\n",
    );
    const { queue, log } = scriptedQueue([{ status: "granted" }]);
    await expect(run(checkout, push, queue).run).resolves.toBe(1);
    expect(log).toEqual(["claim", "release"]);
  });
});
