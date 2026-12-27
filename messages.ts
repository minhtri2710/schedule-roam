import { formatTime } from "@earendil-works/pi-roam/v1";
import { schedulePlugin } from "./plugin.ts";

const WHEN: Intl.DateTimeFormatOptions = {
	...({ weekday: "short", day: "numeric", month: "short", year: "numeric" } as const),
	...({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const),
};
const MINUTE = 60_000;
const UNITS = [
	[1440 * MINUTE, "d"],
	[60 * MINUTE, "h"],
	[MINUTE, "min"],
] as const;

/** In the largest unit that fits whole, else in minutes. */
function duration(ms: number): string {
	const [unit, name] = UNITS.find(([each]) => ms % each === 0) ?? UNITS[2];
	return `${Number((ms / unit).toFixed(2))} ${name}`;
}

export const messages = schedulePlugin.messages({
	en: {
		kindTitle: "Schedule",
		toolsNote:
			"Agents can send themselves a prompt later, once or repeatedly. Each delivery is a turn and uses the model.",
		toolsHidden:
			"Disabled here: agents here and below get no schedule tools. Schedules already set still run: cancel them in their session, under + and Schedule.",
		none: "Nothing is scheduled in this session. Ask its agent to remind you, or itself, of something.",
		noAccess: "You may not see this session's schedules.",
		next: (at: number) => `Next ${formatTime(at, WHEN)}`,
		repeats: (every: number | null, cron: string | null, tz: string) =>
			cron !== null ? `cron ${cron} (${tz})` : every !== null ? `every ${duration(every)}` : "once",
		fired: (fires: number, max: number | null) => (max === null ? `sent ${fires}×` : `sent ${fires} of ${max}`),
		cancel: "Cancel",
		cancelOne: (prompt: string) => `Cancel: ${prompt}`,
		toolCreate: "Set reminders and repeating prompts",
		toolList: "List a session's schedules",
		toolCancel: "Cancel schedules",
	},
});
