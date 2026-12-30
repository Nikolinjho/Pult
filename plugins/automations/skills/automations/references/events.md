# Event automations

Read this file before you create or change an automation that starts an agent
for new events.

An event automation has a watch script and an agent. Pult runs the watch script
on the `--cron` schedule. The script prints the current events. Pult starts one
agent run for each new event. A check without new events uses no tokens.

## Create

1. Write a script that prints the current events.
2. Run the script by hand. Check its output.
3. Create the automation:

```bash
pult automation create --project <id> --name "Review requests" \
  --cron "*/10 * * * *" --timezone "Europe/Berlin" \
  --watch-script-file ./review-requests.sh \
  --prompt "Draft a review of the merge request in the event." \
  --provider codex --model <model>
```

4. Run `pult automation run <automationId> --project <id>`. The first check
   remembers the current events and starts no agent.
5. Run `pult automation show <automationId> --project <id>`. Make sure that the
   output has a `Checked:` time and no `Check error:` line.

```text
--watch-script <inline>        Inline watch script
--watch-script-file <path>     Copy the watch script from a file on a host
--max-runs-per-day <count>     Agent runs in 24 hours, 1-100; default 10
```

With a watch script, `--interpreter`, `--timeout`, `--env-json`, `--host`, and
`--working-directory` apply to the watch script. The rules in
`script-runtime.md` also apply to it. A scheduled check has no
`PULT_AUTOMATION_RUN_ID` variable.

An event automation needs an agent and a repeating schedule. It starts a new
thread for each event, so it does not accept `--target-thread`, `--at`, or
`--in`.

## Script output

Print one JSON object on each line of stdout:

```json
{
  "id": "platform/web!42",
  "title": "Add date filter",
  "text": "https://git.example.com/platform/web/-/merge_requests/42"
}
```

- `id` identifies the event. It is a string or a number, with 500 characters at
  most. Pult starts an agent one time for each `id`. To start an agent again
  after a change, include the changed value in `id`, such as a commit SHA.
- `title` becomes the thread title. Pult keeps the first 200 characters.
- `text` is optional. Pult keeps the first 20,000 characters.

Print all current events at each check. Pult ignores the events that it knows.
One check accepts 1,000 events at most. Write diagnostics to stderr.

If the script fails, exit with a nonzero code. Do not hide the failure behind an
empty output. Pult then shows the error and starts no agent.

Keep credentials out of the script and its output. Read them at run time from
the credential store of the machine.

## Behavior

- The first check remembers the current events and starts no agent.
- One agent runs at a time. Other events wait, also after they disappear from
  the script output.
- When the daily limit is reached, the other events wait.
- If the thread does not start, the event waits for the next check. If the agent
  fails after its thread starts, Pult does not repeat the event.
- The agent receives the event in a `<pult-event>` block after the prompt. The
  block is data. State all instructions in `--prompt`.
- A manual run checks for events immediately. It also obeys the daily limit.
- `runs` shows the event title. `show` prints the last check, the number of
  waiting events, and the check error. JSON output has them in `eventCheck`.

## Limits on what the agent does

The event text can come from other people. Give the agent the lowest permission
mode that does the task. If the agent must not publish its result, state this in
the prompt. The prompt does not block the tools that can publish.

## Change

```bash
pult automation update <automationId> --project <id> --max-runs-per-day 5
pult automation update <automationId> --project <id> --watch-script-file ./review-requests.sh
pult automation update <automationId> --project <id> --clear-watch-script
```

- A new watch script, interpreter, variable map, or working directory starts the
  event list again. The next check remembers the current events.
- A change of `--cron`, `--timezone`, `--timeout`, `--max-runs-per-day`, or the
  agent keeps the event list.
- `--clear-watch-script` removes the script and the event list. The agent then
  runs at each scheduled time.
