---
name: local-servers
description: List or stop a thread's local development servers.
---

Run `pult local-servers list <thread-id> --json` to see listening TCP ports, process names, full command lines, start times (`startedAt`, epoch milliseconds, or null when the host cannot report it), PIDs, sources, and snapshot identities. The environment's macOS or Linux machine needs `lsof`. The local servers row above the thread's composer and the Local servers section in its Info tab show the same listeners, and can open each one at `http://localhost:<port>` in the Pult browser.

Run `pult local-servers stop <thread-id> <identity>` with the identity from the list. A thread process inherits its agent or terminal identifier. Other same-user processes with a working directory inside the workspace require `--confirm-external`. Confirm the process name and port with its owner before stopping an external process. Stopping sends SIGTERM to one process and checks that the port has been released.

SDK callers use `sdk.plugins.callRpc({pluginId: "pult--local-servers", method, input, outputSchema})`. Invoke the `list` method with `{threadId}`, and `stop` with `{threadId, identity, confirmExternal}`.
