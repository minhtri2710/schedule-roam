// The schedule tools kind: one switch per tool, one thing seeded in Pi, so every session has them unless a place hides it.
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { schedulePlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const SCHEDULE_SWITCHES = ["create", "list", "cancel"] as const;

export const ScheduleTools = schedulePlugin.thing("tools", toolSwitches(SCHEDULE_SWITCHES, "Schedule"));
