---
name: keep-awake
description: Inspect idle-sleep prevention during agent work and select the hosts where it applies.
---

Run `pult keep-awake status --json` to see the setting, host selection and the latest reported idle-sleep state for each selected host. The activity rows list the threads doing work on that machine. An offline host or a host with an unknown state cannot confirm its sleep assertion.

Use `pult keep-awake enable` or `pult keep-awake disable` to change the setting. Use `pult keep-awake hosts all` or `pult keep-awake hosts <host-id>...` to select machines.

Keep Awake holds idle sleep on macOS and Windows while any selected host's agent starts or works. The last thread finishing or waiting for user input releases that host's assertion. The screen may still turn off.
