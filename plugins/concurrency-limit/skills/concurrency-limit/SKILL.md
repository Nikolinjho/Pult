---
name: concurrency-limit
description: "Inspect or change global and per-host thread limits. Check why a thread waits for capacity."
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
```

The overall limit is unlimited by default. Automatic host limits allow one
thread per available processor; `auto` returns a host override to that
default. A limit of `0` pauses new work. Resolve the host with
`pult machine list` before changing a host limit. Omit the value to inspect it;
change limits only for the requested scope and verify the resulting status.
