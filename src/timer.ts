// A schedule is a Durable task asleep until its next slot, beside its row in the conversation's document. It sends its
// prompt and moves on in one commit, so a restart neither loses a delivery nor sends one twice.
import { type Context, obj } from "@earendil-works/pi-roam/v1";
import { inputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	defineDoc,
	defineSignal,
	defineTask,
	type EntryId,
	type Harness,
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
};

export const MAX_SCHEDULES = 20;
const SCAN_PAGE = 100;

export const Schedules = defineDoc<{ schedules: Schedule[] }>({
	kind: schedulePlugin.id("schedules"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ schedules: [] }),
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
				const remove = () => {
					doc.schedules = doc.schedules.filter(({ id }) => id !== task.input.id);
					return DONE;
				};
				if (schedule.cancelOnMessage && (await personWrote(tx, runtime.conversationId, schedule.after)))
					return remove();
				// A delivery still waiting behind a long run: this slot is skipped, so repeats don't pile up.
				const last = await tx.submissionByRequest(runtime.conversationId, requestOf(schedule));
				const next = followingAt(schedule, schedule.nextAt, runtime.now());
				if (last?.status !== "queued") {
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
	await tx.signal(task, Cancelled, String(nextAt), {});
	return true;
}
