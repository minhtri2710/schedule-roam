// The timer task is installed in every conversation, whatever the switches: a schedule already set still fires.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { SCHEDULE_SWITCHES, ScheduleTools } from "./contract.ts";
import { schedulePlugin } from "./plugin.ts";
import { Timer } from "./src/timer.ts";
import { scheduleTools } from "./src/tools.ts";

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: schedulePlugin.id("timers"), tasks: [Timer] })]);
	switchedTools(self, ScheduleTools, scheduleTools());
	switchesTools(self, ScheduleTools, {
		description:
			"Reminders for this session: send yourself a prompt later, once, at an interval or by cron; list, cancel.",
		instructions:
			"Each delivery is a turn and costs model quota: use every and cron sparingly, with maxIterations when the work has an end.",
		names: SCHEDULE_SWITCHES,
		seed: "Schedule",
		scope: "main",
	});
});
