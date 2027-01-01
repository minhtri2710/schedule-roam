# Changelog

## [Unreleased]

- Added: a list of a session's schedules for people, under + and Schedule, with Cancel. Usual cron repeats are in words,
  the list is in English and Vietnamese, and Cancel is at least 44 px high on touch screens.
- Added: a switch for each repeating schedule in that list. Off, it stays listed and sends nothing, also after a restart;
  on again, it goes on at its next regular time. The agent's `list` says `off`.
- Added: Run now for each schedule in that list sends its prompt at once, also one that is off. Its next time and its
  count stay as they are, and one turn starts however often it is pressed while that turn waits or runs.
- Fixed: a double click on Cancel could also cancel the schedule whose row moved up under the pointer. For 0.8 s after a
  press on Cancel or a switch, the list takes no other.
- Fixed: `create` and `cancel` took a cron expression, duration, time zone or id of any length; one of megabytes held up
  the session and was kept whole.
- Fixed: a `cancelOnMessage` reminder a person already answered stayed listed, counted toward the limit and kept the
  worker running until it came due.
- Fixed: once a Stop left a delivery waiting, a repeat sent nothing more until the agent ran again for another reason.
- Fixed: for up to 10 seconds after a run by hand that stood for a planned time had ended, Run now sent nothing and said
  that the prompt was waiting or running.
- Fixed: `list` gave an interval such as 100s as `every 1.6666666666666667m`; now `every 1.67m`.

## [0.1.0]

- First version: one-time, interval and cron schedules, `maxIterations` and `cancelOnMessage`.
