---
name: concurrency-limit
description: "Inspect or change global and per-host thread limits and the git push queue. Check why a thread or a git push waits."
---

# Concurrency limits

Run `pult concurrency-limit status --json` to check limits and thread counts.
For each host, `waiting` lists each thread once. The field `queuedAt` gives
the time of its oldest message in this queue in epoch milliseconds.
Check `blockedBy` for the current limit. The global limit takes priority
over the host limit. A null value means that neither limit prevents a start.
The `unassigned` list contains threads without a matching host.

```sh
pult concurrency-limit global [unlimited|<limit>] [--json]
pult concurrency-limit host <host-id> [auto|<limit>] [--json]
pult concurrency-limit push <host-id> [auto|off|<limit>] [--json]
```

The overall limit is unlimited by default. Automatic host limits
follow the processors and memory of the host; `auto` returns a host override to
that default. A limit of `0` pauses new work. Resolve the host with
`pult machine list` before changing a host limit. Omit the value to inspect it;
change limits only for the requested scope and verify the resulting status.

## Git push queue

The push limit sets how many `git push` commands from agents run at the same
time on one host. It applies to repositories with a pre-push hook. For each
host, `pushes` lists the running and waiting pushes.

When `git push` prints that it waits for another push, keep the command running.
Do not start the push again and do not add `--no-verify`. The push starts when
its turn comes. If the push prints that the remote already has the commits, the
push is complete.
