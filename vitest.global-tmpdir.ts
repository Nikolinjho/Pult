import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { killProcessesReferencingPath } from "./packages/test-helpers/src/process-sweep.js";

const ACTIVE = Symbol.for("@pult/vitest-tmpdir-sandbox");

interface Sandbox {
  root: string;
  previous: string | undefined;
  previousThreadId: string | undefined;
  references: number;
}

type SandboxHolder = { [ACTIVE]?: Sandbox };

export default function setup(): () => Promise<void> {
  const holder = globalThis as SandboxHolder;
  let sandbox = holder[ACTIVE];
  if (sandbox === undefined) {
    const previous = process.env.TMPDIR;
    sandbox = {
      root: mkdtempSync(join(tmpdir(), "pult-vt-")),
      previous,
      previousThreadId: process.env.PULT_THREAD_ID,
      references: 0,
    };
    holder[ACTIVE] = sandbox;
    process.env.TMPDIR = sandbox.root;
    delete process.env.PULT_THREAD_ID;
  }
  sandbox.references += 1;
  return async () => {
    const active = holder[ACTIVE];
    if (active === undefined) return;
    active.references -= 1;
    if (active.references > 0) return;
    delete holder[ACTIVE];
    if (active.previous === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = active.previous;
    if (active.previousThreadId !== undefined) {
      process.env.PULT_THREAD_ID = active.previousThreadId;
    }
    await killProcessesReferencingPath(active.root);
    rmSync(active.root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  };
}
