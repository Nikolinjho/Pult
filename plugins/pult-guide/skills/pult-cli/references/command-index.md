# Core command index

This index lists every command path that the core CLI registers, including aliases: `thread get|view|status` run `thread show`, `thread message|send` run `thread tell`, `thread messages|timeline` run `thread log`, `thread create|new` run `thread spawn`, `terminal read` runs `terminal output`, `plugin uninstall` runs `plugin remove`, and `environment get` runs `environment show`. At the top level `pult host`, `pult hosts`, and `pult machines` run `pult machine`, `pult env` runs `pult environment`, and the plurals `threads`, `projects`, `terminals`, `providers`, `plugins`, and `skills` run their singular command, unless a plugin registers that name. `pult guide commands <group>` prints a group's commands with every option on one page. Check live help for flags and defaults.

## status

- `pult status`

## settings

- `pult settings`
- `pult settings show`
- `pult settings mobile-app`
- `pult settings ai-services`
- `pult settings ai-services show`
- `pult settings ai-services set`
- `pult settings ai-services test`
- `pult settings general`
- `pult settings replay-onboarding`
- `pult settings completed-turns`
- `pult settings tool-timeline`
- `pult settings experiment`
- `pult settings keyboard`
- `pult settings keyboard hints`
- `pult settings keyboard list`
- `pult settings keyboard set`
- `pult settings keyboard reset`
- `pult settings ui`
- `pult settings ui list`
- `pult settings ui get`
- `pult settings ui set`
- `pult settings ui reset`
- `pult settings usage`
- `pult settings version`
- `pult settings update <version>`
- `pult settings reload`

`pult settings usage` accepts `--refresh` to fetch fresh provider usage.

## remote

- `pult remote`
- `pult remote status`
- `pult remote enable`
- `pult remote disable`
- `pult remote sign-in-link`
- `pult remote devices`
- `pult remote approve`
- `pult remote deny`
- `pult remote revoke`
- `pult remote password`
- `pult remote password set`
- `pult remote password clear`
- `pult remote passkey`
- `pult remote passkey list`
- `pult remote passkey remove`
- `pult remote audit`
- `pult remote unlock`

## project

- `pult project`
- `pult project source`
- `pult project source add`
- `pult project source update`
- `pult project source delete`
- `pult project attachment`
- `pult project attachment upload`
- `pult project attachment download`
- `pult project list`
- `pult project discover`
- `pult project history`
- `pult project reorder`
- `pult project branches`
- `pult project paths`
- `pult project commands`
- `pult project files`
- `pult project content`
- `pult project create`
- `pult project show`
- `pult project update`
- `pult project delete`
- `pult project settings`
- `pult project settings set`
- `pult project pull`

## prompt-history

- `pult prompt-history`
- `pult prompt-history list`

## provider

- `pult provider`
- `pult provider list`
- `pult provider enable`
- `pult provider disable`
- `pult provider models`

Use `--selected-model <model-id>` to discover its reasoning choices and include selected-only entries.

## machine

- `pult machine`
- `pult machine providers`
- `pult machine enroll`
- `pult machine env`
- `pult machine env list`
- `pult machine env set`
- `pult machine env unset`
- `pult machine create`
- `pult machine list`
- `pult machine show`
- `pult machine reconnect`
- `pult machine rename`
- `pult machine remove`
- `pult machine suspend`
- `pult machine resume`
- `pult machine reconcile`
- `pult machine retry-cleanup`
- `pult machine retry-update`
- `pult machine provider-cli`
- `pult machine provider-cli status`
- `pult machine provider-cli install`

## server

- `pult server`
- `pult server export`
- `pult server import`
- `pult server sweeps`
- `pult server sweeps retry`

## updates

- `pult updates`
- `pult updates status`
- `pult updates apply`

## terminal

- `pult terminal`
- `pult terminal list`
- `pult terminal create`
- `pult terminal start`
- `pult terminal run`
- `pult terminal show`
- `pult terminal attach`
- `pult terminal send`
- `pult terminal resize`
- `pult terminal output`
- `pult terminal read`
- `pult terminal wait`
- `pult terminal rename`
- `pult terminal restart`
- `pult terminal close`
- `pult terminal stop`

## thread

- `pult thread`
- `pult thread wait`
- `pult thread spawn`
- `pult thread create`
- `pult thread new`
- `pult thread fork`
- `pult thread handoff`
- `pult thread list`
- `pult thread show`
- `pult thread get`
- `pult thread view`
- `pult thread status`
- `pult thread log`
- `pult thread messages`
- `pult thread timeline`
- `pult thread output`
- `pult thread open`
- `pult thread pane`
- `pult thread section`
- `pult thread section list`
- `pult thread section create`
- `pult thread section rename`
- `pult thread section delete`
- `pult thread section move`
- `pult thread folder`
- `pult thread search`
- `pult thread search-index`
- `pult thread history`
- `pult thread read`
- `pult thread unread`
- `pult thread reorder-pinned`
- `pult thread count`
- `pult thread queue`
- `pult thread queue list`
- `pult thread queue create`
- `pult thread queue update`
- `pult thread queue send`
- `pult thread queue delete`
- `pult thread queue reorder`
- `pult thread queue group`
- `pult thread tabs`
- `pult thread tabs show`
- `pult thread tabs set`
- `pult thread update`
- `pult thread archive`
- `pult thread unarchive`
- `pult thread restore-environment`
- `pult thread pin`
- `pult thread unpin`
- `pult thread snooze`
- `pult thread unsnooze`
- `pult thread regenerate-title`
- `pult thread delete`
- `pult thread undo-delete`
- `pult thread edit-message`
- `pult thread restore-files`
- `pult thread tell`
- `pult thread message`
- `pult thread send`
- `pult thread retry`
- `pult thread stop`
- `pult thread compact`
- `pult thread context`
- `pult thread workspace-folders`
- `pult thread commands`
- `pult thread options`
- `pult thread clear`
- `pult thread cancel-plan`
- `pult thread clear-goal`
- `pult thread interactions`
- `pult thread interactions list`
- `pult thread interactions show`
- `pult thread interactions approve`
- `pult thread interactions grant`
- `pult thread interactions answer`
- `pult thread interactions respond`
- `pult thread interactions deny`

## environment

- `pult environment`
- `pult environment providers`
- `pult environment create`
- `pult environment list`
- `pult environment delete`
- `pult environment cleanup`
- `pult environment show`
- `pult environment get`
- `pult environment paths`
- `pult environment update`
- `pult environment commit`
- `pult environment archive-threads`

## file

- `pult file`
- `pult file read`
- `pult file write`
- `pult file list`
- `pult file paths`
- `pult file mkdir`
- `pult file move`
- `pult file remove`

## theme

- `pult theme`
- `pult theme list`
- `pult theme set`
- `pult theme dir`
- `pult theme favicon`
- `pult theme favicon set`
- `pult theme favicon reset`
- `pult theme show`
- `pult theme import`
- `pult theme duplicate`
- `pult theme reset`

## plugin

- `pult plugin`
- `pult plugin search`
- `pult plugin list`
- `pult plugin source`
- `pult plugin install`
- `pult plugin install-jobs`
- `pult plugin cancel-install`
- `pult plugin new`
- `pult plugin types`
- `pult plugin migrate`
- `pult plugin build`
- `pult plugin dev`
- `pult plugin reload`
- `pult plugin rpc`
- `pult plugin rpc list`
- `pult plugin rpc inspect`
- `pult plugin rpc call`
- `pult plugin enable`
- `pult plugin disable`
- `pult plugin safe-mode`
- `pult plugin prune`
- `pult plugin config`
- `pult plugin token`
- `pult plugin run`
- `pult plugin logs`
- `pult plugin remove`
- `pult plugin uninstall`

## marketplace

- `pult marketplace`
- `pult marketplace list`
- `pult marketplace refresh`

## skill

- `pult skill`
- `pult skill list`
- `pult skill show`
- `pult skill files`
- `pult skill update`
- `pult skill delete`
- `pult skill search`
- `pult skill registry`
- `pult skill registry detail`
- `pult skill install`

## guide

- `pult guide`

## diagnostics

- `pult diagnostics`
- `pult diagnostics cli-errors`

## usage

- `pult usage`
- `pult usage report`

## voice

- `pult voice`
- `pult voice transcribe`

## browser

- `pult browser`
- `pult browser instances`
- `pult browser tabs`
- `pult browser create`
- `pult browser acquire`
- `pult browser connection`
- `pult browser release`
- `pult browser reveal`
- `pult browser close`
- `pult browser capture`
- `pult browser watch`
- `pult browser import-sources`
- `pult browser import-cookies`
- `pult browser logins`
- `pult browser logins list`
- `pult browser logins sign-in`
- `pult browser logins enable`
- `pult browser logins disable`
- `pult browser logins remove`
- `pult browser logins add`
