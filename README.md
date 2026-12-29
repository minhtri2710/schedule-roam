# Schedule

Lets an agent send itself a prompt later: once, at an interval, or by a cron expression. Ask in plain words, such as
"in 30 minutes, check the deploy" or "every weekday at 9, summarize the open issues, five times".

A Pi Roam version of [pi-schedule](https://github.com/minhtri2710/pi-schedule).

## What the agent gets

The tools `create`, `list` and `cancel`, behind code mode in `beowulf__schedule__tools`, in a session's main
conversation. A place's Settings, under Agent tools, switches each one off.

## What people get

In a session, press + beside the chat and choose Schedule: the list of what is scheduled there, when each comes next,
and Cancel. What repeats also has a switch: off, it stays in the list and sends nothing; on again, it goes on at its
next regular time, and what it missed is not made up. The agent sees in its `list` that a person turned one off, and has
no tool to turn it on. Usual repeats are in words, such as "Monday to Friday at 09:00"; others show their cron code. The
list is in English and Vietnamese. Who may stop the session's agent may cancel and switch; who may only read the session
sees the list. It works also where the agent's tools are switched off, which by itself stops no schedule already set.

## Good to know

- A prompt arrives once the agent is idle, signed "Schedule", and starts a turn that uses your model quota.
- Schedules belong to the session they were set in and survive a restart of Pi. Times missed while Pi was off are
  delivered once when it is back.
- A cron time that the change to summer time skips comes later by as much as the clock jumps: 02:30 comes at 03:30 that
  day, and at 02:30 again the next. If the schedule also has 03:30, one prompt comes for both.
- A repeat that comes due while the last delivery still waits is skipped.
- A prompt already sent and waiting for the agent still arrives after you turn its schedule off or cancel it.
- A version of this plugin from before the switch doesn't know "off": go back to one, and what you turned off sends
  again. Cancel it before you go back to be sure.
- `cancelOnMessage` drops a one-time reminder if a person writes in the session first.
- Limits: 20 schedules per conversation, those turned off included, one minute to 366 days, prompts up to 8,000
  characters, cron expressions up to 500.
- A session with a schedule, also one turned off, keeps its worker process running until the last one ends.
- Unlike pi-schedule there is no `/schedule` command: use the list, or ask the agent.

## Develop

```sh
npm install --ignore-scripts
npm run link
npm run check && npm test
```

The page test needs Chrome or Chromium; `CHROMIUM_BIN` names one it does not find by itself. `PI_ROAM_SHOTS` names the
folder its screenshots go to.
