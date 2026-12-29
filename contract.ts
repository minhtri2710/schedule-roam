// The schedule tools kind: one switch per tool, one thing seeded in Pi, so every session has them unless a place hides it.
// And a session's schedules, for people.
import {
	arr,
	bool,
	EpochMs,
	evolve,
	int,
	method,
	obj,
	opt,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { schedulePlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const SCHEDULE_SWITCHES = ["create", "list", "cancel"] as const;

export const ScheduleTools = schedulePlugin.thing("tools", toolSwitches(SCHEDULE_SWITCHES, "Schedule"));

/** Neither `every` (milliseconds) nor `cron`: once. */
export const ScheduleRow = obj({
	id: str(),
	prompt: str(),
	nextAt: EpochMs,
	fires: int(),
	every: opt(int()),
	cron: opt(str()),
	tz: opt(str()),
	maxIterations: opt(int()),
});
export type ScheduleRow = Static<typeof ScheduleRow>;

const SessionSchedulesV1 = schedulePlugin.remote("session-schedules", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { schedules: arr(ScheduleRow) },
	methods: { cancel: method(obj({ id: str() })) },
	ticks: { read: { gives: ["schedules"] }, stop: { gives: ["cancel"] } },
});

/**
 * A session's schedules, on its worker. The ticks are the session's agent's: who may stop it may cancel, and turn a
 * repeating one off and on. `off`: the ids of those turned off.
 */
export const SessionSchedules = evolve(SessionSchedulesV1, (e) =>
	e
		.addState("off", arr(str()))
		.addMethod("setOff", obj({ id: str(), off: bool() }), obj({}))
		.changeTick("read", { gives: ["schedules", "off"] })
		.changeTick("stop", { gives: ["cancel", "setOff"] }),
);
