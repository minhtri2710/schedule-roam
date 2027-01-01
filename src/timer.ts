// A schedule is a Durable task asleep until its next slot, beside its row in the conversation's document. It sends its
// prompt and moves on in one commit, so a restart neither loses a delivery nor sends one twice.
import { type Context, invalid, obj } from "@earendil-works/pi-roam/v1";
import { inputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	type Conversation,
	type ConversationId,
	defineDoc,
	defineSignal,
	defineTask,
	type EntryId,
	type Harness,
	LiveDoc,
	type TaskId,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import { schedulePlugin } from "../plugin.ts";
import { followingAt, type Timing } from "./plan.ts";

export type Schedule = Timing & {
	id: string;
	task: TaskId;
	prompt: string;
	nextAt: number;
	fires: number;
	/** The conversation's newest entry when it was set: a person's input after it cancels a `cancelOnMessage` one. */
	after?: EntryId;
	/** The last time a person ran it by hand: the request it was sent as, and when, or until when it was seen waiting. */
	ran?: { request: string; at: number };
};

export const MAX_SCHEDULES = 20;
const SCAN_PAGE = 100;
/** A run by hand this long before a planned time takes its place. */
const SAME_MS = 60_000;
/** How often a planned time looks whether the run by hand in its place has ended. */
const LOOK_MS = 10_000;

export const Schedules = defineDoc<{ schedules: Schedule[] }>({
	kind: schedulePlugin.id("schedules"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ schedules: [] }),
	checkpointWhen: () => true,
});

/** The ids of the repeating schedules a person turned off. Their timers go on from slot to slot and send nothing. */
export const SwitchedOff = defineDoc<{ ids: string[] }>({
	kind: schedulePlugin.id("switched-off"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ ids: [] }),
	checkpointWhen: () => true,
});

/** Wakes a cancelled schedule's timer, which finds its row gone and ends; keyed by slot: Durable takes a key once. */
const Cancelled = defineSignal({ name: schedulePlugin.id("cancelled"), version: 1, schema: obj({}) });

type State = { phase: "sleep" } | { phase: "fire" };
const asleep = (until: number) =>
	({ status: "sleeping", until, signals: [Cancelled.key(String(until))], checkpoint: { phase: "fire" } }) as const;
const DONE = { status: "terminal", outcome: { status: "completed", result: null } } as const;

export const Timer = defineTask<{ id: string }, State, null>({
	name: schedulePlugin.id("timer"),
	version: 1,
	initial: () => ({ phase: "sleep" }),
	phases: {
		sleep: async (task, runtime, context) => {
			await runtime.commit(async (tx) => {
				const { schedules } = await tx.doc(Schedules, runtime.conversationId);
				const schedule = schedules.find(({ id }) => id === task.input.id);
				return schedule === undefined ? DONE : asleep(schedule.nextAt);
			}, context);
		},
		fire: async (task, runtime, context) => {
			const conversation = (await runtime.conversation(runtime.conversationId, context))!;
			await runtime.commit(async (tx) => {
				const doc = await tx.doc(Schedules, runtime.conversationId);
				const schedule = doc.schedules.find(({ id }) => id === task.input.id);
				if (schedule === undefined) return DONE;
				// Turned on again after its slot came due: that one was missed while off.
				if (runtime.now() < schedule.nextAt) return asleep(schedule.nextAt);
				const now = runtime.now();
				const off = (await tx.doc(SwitchedOff, runtime.conversationId)).ids.includes(schedule.id);
				const remove = () => {
					doc.schedules = doc.schedules.filter(({ id }) => id !== task.input.id);
					return DONE;
				};
				if (schedule.cancelOnMessage && (await personWrote(tx, runtime.conversationId, schedule.after)))
					return remove();
				// A delivery still waiting behind a long run: this slot is skipped, so repeats don't pile up.
				const last = await sentAs(tx, runtime.conversationId, requestOf(schedule));
				// So is one that a run by hand stands for, once that ended well. Until then the row stays: a run that fails or is
				// stopped stands for nothing. Without the signal, whose key serves one sleep: a cancelled one ends at the next look.
				const byHand = off ? undefined : await sentAs(tx, runtime.conversationId, schedule.ran?.request);
				if (byHand === "queued") schedule.ran!.at = now;
				const isByHand = byHand !== undefined && byHand !== "unanswered" && isStoodFor(schedule, now);
				if (isByHand && byHand !== "done")
					return { status: "sleeping", until: now + LOOK_MS, checkpoint: { phase: "fire" } };
				const next = followingAt(schedule, schedule.nextAt, now);
				if (!off && last !== "queued" && !isByHand) {
					schedule.fires += 1;
					const { id, fires, maxIterations, prompt } = schedule;
					const count = maxIterations === undefined ? "" : ` ${fires}/${maxIterations}`;
					await conversation.admit(tx, {
						...inputDraft(AUTHOR, `[scheduled ${id}${count}] ${prompt}`, []),
						whenBusy: "followUp",
						requestId: requestOf(schedule),
					});
				}
				if (next === undefined || schedule.fires === schedule.maxIterations) return remove();
				schedule.nextAt = next;
				return asleep(next);
			}, context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

const AUTHOR = { kind: "plugin", plugin: schedulePlugin.name, name: "Schedule" } as const;

const requestOf = ({ id, fires }: Pick<Schedule, "id" | "fires">) => `${schedulePlugin.name}:${id}:${fires}`;

/** How far a delivery is; `undefined` also for one a Stop left waiting: the next goes out together with it, as one turn. */
async function sentAs(tx: Tx, conversation: ConversationId, request: string | undefined) {
	const status = request && (await tx.submissionByRequest(conversation, request))?.status;
	const isLeft = status === "queued" && (await tx.doc(LiveDoc, conversation)).run === undefined;
	return isLeft ? undefined : status || undefined;
}

/** Whether the last run by hand stands for all that is due at `now`: sent just before it, and no later time missed since. */
function isStoodFor(schedule: Schedule, now: number): boolean {
	const end = schedule.ran!.at + SAME_MS;
	return schedule.nextAt < end && (followingAt(schedule, schedule.nextAt, end - 1) ?? Number.POSITIVE_INFINITY) > now;
}

/** Whether a person's input was placed in `conversation` after entry `after`. */
async function personWrote(tx: Tx, conversation: ConversationId, after: EntryId | undefined): Promise<boolean> {
	const query = { conversationId: conversation, ...(after === undefined ? {} : { minEntryId: after }) };
	let page = await tx.scanEntries(query, SCAN_PAGE);
	for (;;) {
		if (page.items.some((entry) => entry.id !== after && inputAuthor(entry)?.kind === "person")) return true;
		if (page.next === undefined) return false;
		page = await tx.scanEntries(query, SCAN_PAGE, page.next);
	}
}

/** Takes off each `cancelOnMessage` schedule of `conversation` a person wrote after, ahead of its slot. */
export async function dropAnswered(
	durable: Pick<Harness, "commit" | "snapshot">,
	conversation: ConversationId,
	context: Context,
): Promise<void> {
	const doc = await durable.snapshot(Schedules, conversation, context);
	for (const { id, cancelOnMessage, after } of doc?.schedules ?? []) {
		if (!cancelOnMessage) continue;
		// One commit each: after a signal, a commit reads no more tasks.
		await durable.commit(async (tx) => {
			if (await personWrote(tx, conversation, after)) await removeSchedule(tx, conversation, id);
		}, context);
	}
}

/** Sets a schedule in `conversation` and starts its timer; its id. */
export async function addSchedule(
	tx: Tx,
	conversation: ConversationId,
	prompt: string,
	{ firstAt, timing }: { firstAt: number; timing: Timing },
): Promise<string> {
	const doc = await tx.doc(Schedules, conversation);
	if (doc.schedules.length >= MAX_SCHEDULES)
		throw new Error(`At most ${MAX_SCHEDULES} schedules at once; cancel one first`);
	const after = await tx.latestEntryId(conversation);
	const id = crypto.randomUUID().slice(0, 8);
	const task = await tx.createTask(
		Timer,
		{ id },
		{ ownership: { kind: "conversation" }, conversationId: conversation, background: true },
	);
	doc.schedules.push({
		id,
		task,
		prompt,
		nextAt: firstAt,
		fires: 0,
		...timing,
		...(after === undefined ? {} : { after }),
	});
	return id;
}

/** Takes schedule `id` off and ends its timer; `false`: no such schedule. */
export async function removeSchedule(tx: Tx, conversation: ConversationId, id: string): Promise<boolean> {
	const doc = await tx.doc(Schedules, conversation);
	const found = doc.schedules.find((schedule) => schedule.id === id);
	if (found === undefined) return false;
	const { task, nextAt } = found;
	doc.schedules = doc.schedules.filter((schedule) => schedule.id !== id);
	const switched = await tx.doc(SwitchedOff, conversation);
	if (switched.ids.includes(id)) switched.ids = switched.ids.filter((each) => each !== id);
	await tx.signal(task, Cancelled, String(nextAt), {});
	return true;
}

/** Turns repeating schedule `id` off, or on again from its next slot after `now`; one that is gone stays gone. */
export async function switchSchedule(
	tx: Tx,
	conversation: ConversationId,
	{ id, off }: { id: string; off: boolean },
	now: number,
): Promise<void> {
	const schedule = (await tx.doc(Schedules, conversation)).schedules.find((each) => each.id === id);
	if (schedule === undefined) return;
	if (schedule.every === undefined && schedule.cron === undefined)
		throw invalid("args", "Only a repeating schedule can be turned off");
	const switched = await tx.doc(SwitchedOff, conversation);
	if (switched.ids.includes(id) === off) return;
	switched.ids = off ? [...switched.ids, id] : switched.ids.filter((each) => each !== id);
	if (!off && schedule.nextAt <= now) schedule.nextAt = followingAt(schedule, schedule.nextAt, now) ?? schedule.nextAt;
}

/**
 * Sends schedule `id`'s prompt now, its next slot and its count left as they are; `press` names the press, which sends
 * once however often it arrives. `false`: nothing sent, as it is gone, due this moment, or its last turn waits or runs.
 */
export async function runSchedule(
	tx: Tx,
	conversation: Conversation,
	{ id, press }: { id: string; press: string },
	now: number,
): Promise<boolean> {
	const request = `${schedulePlugin.name}:${id}:now:${press}`;
	if ((await tx.submissionByRequest(conversation.id, request)) !== undefined) return true;
	const schedule = (await tx.doc(Schedules, conversation.id)).schedules.find((each) => each.id === id);
	if (schedule === undefined) return false;
	const off = (await tx.doc(SwitchedOff, conversation.id)).ids.includes(id);
	// Due, and its timer about to send it; but behind a run by hand the timer only looks now and then whether that ended.
	const isHeld = schedule.ran !== undefined && isStoodFor(schedule, now);
	if (!off && schedule.nextAt <= now && !isHeld) return false;
	for (const last of [requestOf(schedule), schedule.ran?.request]) {
		const status = await sentAs(tx, conversation.id, last);
		if (status === "queued" || status === "placed") return false;
	}
	await conversation.admit(tx, {
		...inputDraft(AUTHOR, `[scheduled ${id}] ${schedule.prompt}`, []),
		whenBusy: "followUp",
		requestId: request,
	});
	schedule.ran = { request, at: now };
	return true;
}
