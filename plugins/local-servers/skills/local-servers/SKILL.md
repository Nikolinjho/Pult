---
name: local-servers
description: List or stop a thread's local development servers.
---

Run `pult local-servers list <thread-id> --json` to see listening TCP ports, process names, PIDs, sources, and snapshot identities. The environment's macOS or Linux machine needs `lsof`. The Local servers section in the thread's Info tab shows the same listeners.

Run `pult local-servers stop <thread-id> <identity>` with the identity from the list. A thread process inherits its agent or terminal identifier. Other same-user processes with a working directory inside the workspace require `--confirm-external`. Confirm the process name and port with its owner before stopping an external process. Stopping sends SIGTERM to one process and checks that the port has been released.

SDK callers use `sdk.plugins.callRpc({pluginId: "pult--local-servers", method, input, outputSchema})`. Invoke the `list` method with `{threadId}`, and `stop` with `{threadId, identity, confirmExternal}`.
