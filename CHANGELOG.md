# Changelog

## [Unreleased]

- Fixed: a `cancelOnMessage` reminder a person already answered stayed listed, counted toward the limit and kept the
  worker running until it came due.

## [0.1.0]

- First version: one-time, interval and cron schedules, `maxIterations` and `cancelOnMessage`.
