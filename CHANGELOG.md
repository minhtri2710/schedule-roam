# Changelog

## [Unreleased]

- Added: a list of a session's schedules for people, under + and Schedule, with Cancel. Usual cron repeats are in words,
  the list is in English and Vietnamese, and Cancel is at least 44 px high on touch screens.
- Added: a switch for each repeating schedule in that list. Off, it stays listed and sends nothing, also after a restart;
  on again, it goes on at its next regular time. The agent's `list` says `off`.
- Fixed: a double click on Cancel could also cancel the schedule whose row moved up under the pointer. For 0.8 s after a
  press on Cancel or a switch, the list takes no other.
- Fixed: `create` and `cancel` took a cron expression, duration, time zone or id of any length; one of megabytes held up
  the session and was kept whole.
- Fixed: a `cancelOnMessage` reminder a person already answered stayed listed, counted toward the limit and kept the
  worker running until it came due.
- Fixed: `list` gave an interval such as 100s as `every 1.6666666666666667m`; now `every 1.67m`.

## [0.1.0]

- First version: one-time, interval and cron schedules, `maxIterations` and `cancelOnMessage`.
