Keep Pult from starting more agent threads and git pushes than your machines can handle. When a limit is reached, new turns wait in line and start as soon as a running thread goes idle.

## What you get

- An automatic thread limit for each host that follows its processors and memory. A host with 8 processors and 16 GB runs 4 threads.
- A git push queue for each host. When a repository has a pre-push hook, agent pushes above the limit wait in line, so their tests and builds do not run all at once.
- A per-host override. Set a fixed number, or set it back to `auto`.
- An overall limit across all hosts, or `unlimited`.
- A Settings section that lists every host with its capacity, its automatic limit, and its effective limit. Select a host to see which threads wait for capacity and open a thread from the queue.

## How it works

Before Pult sends a message to an idle thread, the plugin counts the threads that are running. If the count meets the limit for that host, or the overall limit, the message waits. The thread shows why it waits. A message to a thread that is already running is not held. When a thread goes idle, fails, or is archived, the plugin rechecks the line.

### Automatic limits

Pult keeps 8 GB of memory for the system and other apps. Each running thread takes 2 GB of the rest, up to one thread per processor. Each push takes 8 GB of the rest. Both limits are at least 1.

### Git push queue

The queue covers `git push` that an agent runs on macOS or Linux. It does not cover pushes from a terminal, tests that an agent runs outside a push, repositories without a pre-push hook, or `--no-verify`. A waiting push prints which thread holds the queue and starts by itself. If the remote received the same commits during the wait, Pult skips the push and its hook. If the queue does not answer, the push runs at once.

## For agents and scripts

Use the `pult concurrency-limit` command:

- `pult concurrency-limit status` shows the effective limits, running counts and queues. The plugin RPC `getUsage` returns the running counts and one entry per waiting thread.
- `pult concurrency-limit global unlimited|<limit>` sets the overall limit.
- `pult concurrency-limit host <host-id> auto|<limit>` sets the thread limit of one host.
- `pult concurrency-limit push <host-id> auto|off|<limit>` sets how many pushes run at once on one host.

Add `--json` for machine-readable output. Limits go from 0 to 10000. A thread limit of 0 holds every new turn in that scope. A push limit starts at 1; `off` turns the queue off.
