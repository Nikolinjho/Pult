## Evaluation

Create two or three realistic prompts. State the expected result for each
prompt. Include near-miss prompts when you tune the description.

Spawn a fresh thread for every test:

```sh
pult thread spawn --project "$PULT_PROJECT_ID" --prompt "<test prompt>" --json
pult thread wait <thread-id>
pult thread output <thread-id>
pult thread log <thread-id>
pult thread show <thread-id> --json
pult git diff <environment-id> --target all --merge-base-branch <branch>
```

Take `<environment-id>` from `environment.id` in the `pult thread show` JSON and
`<branch>` from the first non-null of `environment.mergeBaseBranch`,
`baseBranch` and `defaultBranch`.

Read the transcript, not only the final answer. Check whether the skill
triggered, whether the agent read only relevant resources, and whether the
instructions improved the result.

For an existing skill, compare the revision with the previous version. For a
new skill, compare it with a run that does not expose the skill. Use an
objective check when the result has a machine-verifiable contract.
