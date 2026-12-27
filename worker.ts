// The timer task is installed in every conversation, whatever the switches: a schedule already set still fires.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	SessionHarness,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { SCHEDULE_SWITCHES, ScheduleTools } from "./contract.ts";
import { schedulePlugin } from "./plugin.ts";
import { serveSchedules } from "./src/shown.ts";
import { dropAnswered, Timer } from "./src/timer.ts";
import { scheduleTools } from "./src/tools.ts";

export default defineFacet((host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: schedulePlugin.id("timers"), tasks: [Timer] })]);
	contribute(host, schedulePlugin.id("answered"), (object) => {
		const harness = object.registry(SessionHarness);
		object.contribute(HarnessPlugins, [
			defineExtension({
				name: schedulePlugin.id("answered"),
				hooks: [
					hook(GenerationTask, {
						// The request that answers a person: their input is placed by now.
						beforeRequest: async (_request, api, context) => {
							const open = harness.value;
							if (open !== undefined) await dropAnswered(open.durable, api.conversationId, context);
							return undefined;
						},
					}),
				],
			}),
		]);
	});
	serveSchedules(host);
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
