Keep selected macOS and Windows hosts awake while their agents are working.

## What you get

- One switch in the plugin settings that turns idle-sleep prevention on or off.
- A choice between all hosts and a list of specific hosts.
- Automatic reconnection. When a host connects again, Pult applies the setting again.

## How it works

The plugin runs on each selected host and holds an idle-sleep assertion while a thread on that host is starting or executing work. The last thread finishing or pausing for user input releases the assertion. When Pult stops, the assertion stops with it. The display can still turn off. Closing the lid or choosing Sleep still puts the Mac to sleep.

Use the settings page or the CLI to manage the plugin:

- `pult keep-awake status` shows the configuration and the latest reported idle-sleep state and active thread count per selected host. Settings also list those threads.
- `pult keep-awake enable` and `pult keep-awake disable` change the switch.
- `pult keep-awake hosts all` selects every host. `pult keep-awake hosts` followed by one or more host ids selects specific hosts.

Add `--json` to any command for machine-readable output.

## Requirements

macOS and Windows hosts are supported. On macOS the plugin runs `caffeinate`; on Windows it holds a system-required execution state from a PowerShell process. Neither keeps the display on. On a Linux host, the plugin does nothing and writes a warning to the log.
