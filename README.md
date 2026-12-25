# Schedule

Lets an agent send itself a prompt later: once, at an interval, or by a cron expression. Ask in plain words, such as
"in 30 minutes, check the deploy" or "every weekday at 9, summarize the open issues, five times".

A Pi Roam version of [pi-schedule](https://github.com/minhtri2710/pi-schedule).

## What the agent gets

The tools `create`, `list` and `cancel`, behind code mode in `beowulf__schedule__tools`, in a session's main
conversation. A place's Settings, under Agent tools, switches each one off.

## Good to know

- A prompt arrives once the agent is idle, signed "Schedule", and starts a turn that uses your model quota.
- Schedules belong to the session they were set in and survive a restart of Pi. Times missed while Pi was off are
  delivered once when it is back.
- A repeat that comes due while the last delivery still waits is skipped.
- `cancelOnMessage` drops a one-time reminder if a person writes in the session first.
- Limits: 20 schedules per conversation, one minute to 366 days, prompts up to 8,000 characters.
- A session with a schedule keeps its worker process running until the last one ends.
- Unlike pi-schedule there is no `/schedule` command: ask the agent to list or cancel.

## Develop

```sh
npm install --ignore-scripts
# types and tests come from Pi Roam's own package: link the one your Pi runs
mkdir -p node_modules/@earendil-works
ln -sfn "<pi-roam package folder>" node_modules/@earendil-works/pi-roam
npm run check && npm test
```
