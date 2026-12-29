import { agentTool, arr, bool, described, int, invalid, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { ScheduleTools } from "../contract.ts";
import { DURATION_RANGE, planSchedule } from "./plan.ts";
import { addSchedule, MAX_SCHEDULES, removeSchedule, type Schedule, Schedules, SwitchedOff } from "./timer.ts";

const MAX_PROMPT = 8_000;
/** Room for every value of each cron field written out. */
const MAX_CRON = 500;
const MAX_WORD = 100;

const Row = obj({
	id: str(),
	prompt: str(),
	next: described(str(), "When it fires next, or would if it is off, ISO 8601 in UTC."),
	fires: described(int(), "How often it was delivered."),
	repeats: described(str(), "once, every <n>m, or cron <fields> (<zone>)."),
	maxIterations: opt(int()),
	cancelOnMessage: opt(bool()),
	off: opt(described(bool(), "A person turned it off: it doesn't fire.")),
});

const cadence = ({ cron, tz, every }: Schedule) =>
	cron !== undefined
		? `cron ${cron} (${tz})`
		: every !== undefined
			? `every ${Number((every / 60_000).toFixed(2))}m`
			: "once";

export function scheduleTools() {
	return [create(), list(), cancel()];
}

function create() {
	return defineTool({
		name: agentTool(ScheduleTools.name, "create"),
		scope: "main",
		description:
			"Sends you `prompt` later as a message: once (`in`), at an interval (`every`) or by a cron expression (`cron`); " +
			`give exactly one. It arrives once you are idle, also after a restart; at most ${MAX_SCHEDULES} at once. ` +
			"Times missed while Pi was off are delivered once. Answers the id and the first time.",
		parameters: obj({
			prompt: described(
				str({ min: 1, max: MAX_PROMPT }),
				"The message to get, saying all you need to know by then.",
			),
			in: opt(described(str({ max: MAX_WORD }), `Once, after this long: 30m, 2h, 1d (${DURATION_RANGE}).`)),
			every: opt(described(str({ max: MAX_WORD }), `Repeatedly at this interval: 30m, 2h, 1d (${DURATION_RANGE}).`)),
			cron: opt(
				described(str({ max: MAX_CRON }), "Five fields, minute hour day-of-month month day-of-week: 0 9 * * 1-5."),
			),
			tz: opt(described(str({ max: MAX_WORD }), "With cron: its IANA time zone, Europe/Berlin; else the server's.")),
			maxIterations: opt(described(int({ min: 1 }), "With every or cron: stop after this many deliveries.")),
			cancelOnMessage: opt(described(bool(), "With in: drop it if a person writes here first.")),
		}),
		structuredOutputSchema: obj({ id: str(), first: str() }),
		execute: async ({ prompt, ...request }, api, context) => {
			const plan = refused(() => planSchedule(request, api.now()));
			const id = await api.commit((tx) => addSchedule(tx, api.conversationId, prompt, plan), context);
			return answered({ id, first: new Date(plan.firstAt).toISOString() });
		},
	});
}

function list() {
	return defineTool({
		name: agentTool(ScheduleTools.name, "list"),
		scope: "main",
		description:
			"Lists this conversation's schedules. One with `off` was turned off by a person and doesn't fire; only a person " +
			"can turn it on again, in the session under + and Schedule.",
		parameters: obj({}),
		structuredOutputSchema: arr(Row),
		replay: "safe",
		execute: async (_args, api, context) => {
			const { schedules, off } = await api.commit(async (tx) => {
				const doc = await tx.doc(Schedules, api.conversationId);
				const { ids } = await tx.doc(SwitchedOff, api.conversationId);
				return { schedules: doc.schedules.map((schedule) => ({ ...schedule })), off: [...ids] };
			}, context);
			return answered(
				schedules.map((schedule) => ({
					id: schedule.id,
					prompt: schedule.prompt,
					next: new Date(schedule.nextAt).toISOString(),
					fires: schedule.fires,
					repeats: cadence(schedule),
					...(schedule.maxIterations === undefined ? {} : { maxIterations: schedule.maxIterations }),
					...(schedule.cancelOnMessage ? { cancelOnMessage: true } : {}),
					...(off.includes(schedule.id) ? { off: true } : {}),
				})),
			);
		},
	});
}

function cancel() {
	return defineTool({
		name: agentTool(ScheduleTools.name, "cancel"),
		scope: "main",
		description: "Cancels a schedule of this conversation. A delivery already sent still arrives.",
		parameters: obj({ id: described(str({ max: MAX_WORD }), "Its id, from create or list.") }),
		structuredOutputSchema: obj({ cancelled: str() }),
		execute: async ({ id }, api, context) => {
			if (!(await api.commit((tx) => removeSchedule(tx, api.conversationId, id), context)))
				throw invalid("args", `No schedule ${id}`);
			return answered({ cancelled: id });
		},
	});
}

function refused<T>(plan: () => T): T {
	try {
		return plan();
	} catch (error) {
		throw invalid("args", (error as Error).message);
	}
}
