// The tools and the timer in a real session worker. Time passes by moving `Date.now` while the worker is stopped.
import assert from "node:assert/strict";
import { after, afterEach, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import {
	fauxAssistantMessage,
	fauxToolCall,
	type Message,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { SessionSchedules } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TOOLS = "tools.beowulf__schedule__tools__";
const MIN = 60_000;
const realNow = Date.now;

let server: TestServer;
let h: TestHarness;
let got: string[] = [];

before(async () => {
	server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(server, { plugins: [ROOT] }, context);
});
afterEach(() => {
	got = [];
});
after(async () => {
	Date.now = realNow;
	await h?.close(context);
	await server?.close(context);
});

/** Runs `code` as the agent's script and gives its value. */
async function script<T>(code: string): Promise<T> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage("ok"),
	]);
	await h.ask("go", context);
	const { text, isError } = h.results().at(-1)!;
	assert.equal(isError, false, text);
	return JSON.parse(text.slice(text.search(/[[{]/)));
}

const list = () => script<{ id: string; fires: number }[]>(`return await ${TOOLS}list({})`);

const lastUser = (messages: readonly Message[]) => JSON.stringify(messages.findLast(({ role }) => role === "user"));

/** Stops the worker, lets `minutes` pass, starts it again, and gives a due delivery the time to run. */
async function later(minutes: number): Promise<void> {
	h.respond(
		Array.from({ length: 4 }, () => ({ messages }: { messages: readonly Message[] }) => {
			got.push(lastUser(messages));
			return fauxAssistantMessage("done");
		}) as never,
	);
	const now = Date.now;
	Date.now = () => now() + minutes * MIN;
	await h.restart(context);
	await h.harness(context);
	await new Promise((resolve) => setTimeout(resolve, 700));
}

it("delivers a one-time reminder once, though it came due while the worker was off", async () => {
	const { id } = await script<{ id: string }>(
		`return await ${TOOLS}create({ in: "30m", prompt: "check the deploy" })`,
	);
	await later(10);
	assert.deepEqual(got, []);
	await later(25);
	assert.equal(got.length, 1);
	assert.match(got[0]!, new RegExp(`\\[scheduled ${id}\\] check the deploy`));
	assert.match(got[0]!, /plugin/);
	got = [];
	await later(60);
	assert.deepEqual(got, []);
	assert.deepEqual(await list(), []);
});

it("repeats up to maxIterations, missed slots delivered once", async () => {
	await script(`return await ${TOOLS}create({ every: "10m", maxIterations: 2, prompt: "tick" })`);
	await later(45);
	assert.equal(got.length, 1);
	assert.match(got[0]!, / 1\/2\] tick/);
	assert.equal((await list())[0]?.fires, 1);
	await later(10);
	assert.match(got.at(-1)!, / 2\/2\] tick/);
	assert.deepEqual(await list(), []);
});

it("drops a cancelOnMessage reminder once a person writes, and keeps it otherwise", async () => {
	await script(`return await ${TOOLS}create({ in: "10m", cancelOnMessage: true, prompt: "still there?" })`);
	await later(11);
	assert.equal(got.length, 1);
	got = [];
	await script(`return await ${TOOLS}create({ in: "10m", cancelOnMessage: true, prompt: "still there?" })`);
	h.respond([fauxAssistantMessage("hi")]);
	await h.ask("I am here", context);
	await later(11);
	assert.deepEqual(got, []);
	assert.deepEqual(await list(), []);
});

it("drops cancelOnMessage reminders as soon as a person writes, not only when they come due", async () => {
	const one = `${TOOLS}create({ in: "10m", cancelOnMessage: true, prompt: "still there?" })`;
	await script(`await ${one}; return await ${one}`);
	const open = await h.harness(context);
	assert.notEqual(open.durable.wake().at, undefined);
	h.respond([fauxAssistantMessage("hi")]);
	await h.ask("I am here", context);
	assert.equal(open.durable.wake().at, undefined);
	assert.deepEqual(await list(), []);
});

it("cancels, and ends the timer at once", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ in: "1h", prompt: "x" })`);
	const open = await h.harness(context);
	assert.notEqual(open.durable.wake().at, undefined);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
	assert.equal(open.durable.wake().at, undefined);
	await later(61);
	assert.deepEqual(got, []);
});

it("lists an interval that is no whole number of minutes readably", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ every: "100s", prompt: "x" })`);
	const [row] = await script<{ repeats: string }[]>(`return await ${TOOLS}list({})`);
	assert.equal(row?.repeats, "every 1.67m");
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
});

it("refuses a bad request with what is wrong", async () => {
	const { error } = await script<{ error: string }>(
		`try { await ${TOOLS}create({ in: "5s", prompt: "x" }) } catch (error) { return { error: String(error) } }`,
	);
	assert.match(error, /not a duration from 1m to 366d/);
});

it("refuses a cron expression, duration, zone or id of any length", async () => {
	const long = '"0,".repeat(1000) + "0"';
	for (const args of [
		`create({ cron: ${long} + " * * * *", prompt: "x" })`,
		`create({ cron: "0 * * * *", tz: ${long}, prompt: "x" })`,
		`create({ in: ${long}, prompt: "x" })`,
		`create({ every: ${long}, prompt: "x" })`,
		`cancel({ id: ${long} })`,
	]) {
		const [refused] = await script<string[]>(
			`return await ${TOOLS}${args}.then(() => ["made"], (error) => [String(error)])`,
		);
		assert.match(refused!, /Validation failed/, args);
	}
	assert.deepEqual(await list(), []);
});

it("shows people the session's schedules as they change, and cancels one", async () => {
	await h.host.root(async (ctx) => {
		const shown = await ctx.get(SessionSchedules, { session: h.session });
		assert.deepEqual(await until(shown.schedules!, () => true, ctx), []);
		const { id } = await script<{ id: string }>(
			`return await ${TOOLS}create({ cron: "0 9 * * *", tz: "UTC", maxIterations: 3, prompt: "look" })`,
		);
		const [row] = await until(shown.schedules!, (rows) => rows.length === 1, ctx);
		assert.deepEqual(
			{ ...row, nextAt: 0 },
			{ id, prompt: "look", nextAt: 0, fires: 0, cron: "0 9 * * *", tz: "UTC", maxIterations: 3 },
		);
		await shown.cancel!({ id }, ctx);
		await until(shown.schedules!, (rows) => rows.length === 0, ctx);
		await shown.cancel!({ id }, ctx);
	}, context);
	assert.deepEqual(await list(), []);
	await later(1500);
	assert.deepEqual(got, []);
});

/** Turns schedule `id` off or on as a person does in the list. */
const setOff = (id: string, off: boolean) =>
	h.host.root(async (ctx) => {
		const shown = await ctx.get(SessionSchedules, { session: h.session });
		await shown.setOff!({ id, off }, ctx);
		await until(shown.off!, (ids) => ids.includes(id) === off, ctx);
	}, context);

type Listed = { id: string; next: string; fires: number; off?: boolean };
const listed = () => script<Listed[]>(`return await ${TOOLS}list({})`);

it("sends nothing while a person has it off, also after a restart, and goes on at the next regular time", async () => {
	const { id, first } = await script<{ id: string; first: string }>(
		`return await ${TOOLS}create({ every: "10m", prompt: "tick" })`,
	);
	await setOff(id, true);
	assert.equal((await listed())[0]?.off, true);
	await later(25);
	assert.deepEqual(got, []);
	const [row] = await listed();
	assert.deepEqual(row, { ...row, id, fires: 0, off: true });
	assert.equal(Date.parse(row!.next), Date.parse(first) + 20 * MIN);
	await setOff(id, false);
	assert.equal((await listed())[0]?.off, undefined);
	await later(3);
	assert.deepEqual(got, []);
	await later(5);
	assert.equal(got.length, 1);
	assert.match(got[0]!, /\] tick/);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
});

it("does not make up a time that came due just before it is turned on", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ every: "10m", prompt: "tick" })`);
	await setOff(id, true);
	const now = Date.now;
	Date.now = () => now() + 15 * MIN;
	await setOff(id, false);
	await later(0);
	assert.deepEqual(got, []);
	const [row] = await listed();
	assert.equal(row?.fires, 0);
	assert.ok(Date.parse(row!.next) > Date.now());
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
});

it("turns on one that is on without losing a time that is due", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ every: "10m", prompt: "tick" })`);
	const now = Date.now;
	Date.now = () => now() + 15 * MIN;
	await setOff(id, false);
	await later(0);
	assert.equal((await listed())[0]?.fires, 1);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
});

it("forgets that one was off once it is cancelled, and turns off no one-time schedule", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ every: "10m", prompt: "tick" })`);
	await setOff(id, true);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
	const once = await script<{ id: string }>(`return await ${TOOLS}create({ in: "1h", prompt: "x" })`);
	await h.host.root(async (ctx) => {
		const shown = await ctx.get(SessionSchedules, { session: h.session });
		await until(shown.off!, (ids) => ids.length === 0, ctx);
		await shown.setOff!({ id, off: true }, ctx);
		await assert.rejects(shown.setOff!({ id: once.id, off: true }, ctx), /repeating/);
		assert.deepEqual(await until(shown.off!, () => true, ctx), []);
	}, context);
	await script(`return await ${TOOLS}cancel({ id: "${once.id}" })`);
});

/** Presses Run now as a person does; whether it was sent. */
const runNow = (id: string, press: string = crypto.randomUUID()) =>
	h.host.root(async (ctx) => {
		const shown = await ctx.get(SessionSchedules, { session: h.session });
		return (await shown.runNow!({ id, press }, ctx)).sent;
	}, context);

/** Answers each request at once and notes what it asked; the returned function lets the first one end. */
type StreamOptions = { signal?: AbortSignal };
function answering(isHeld = false): () => void {
	const held = Promise.withResolvers<void>();
	if (!isHeld) held.resolve();
	h.respond(
		Array.from({ length: 4 }, () => async (request: { messages: readonly Message[] }, { signal }: StreamOptions) => {
			got.push(lastUser(request.messages));
			signal?.addEventListener("abort", () => held.resolve());
			await held.promise;
			return fauxAssistantMessage("done");
		}) as never,
	);
	return held.resolve;
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function asked(count: number): Promise<void> {
	for (const end = realNow() + 5000; got.length < count && realNow() < end; ) await pause(10);
	assert.equal(got.length, count);
}

it("runs one now, on or off, and leaves its next time and its count as they were", async () => {
	const { id } = await script<{ id: string }>(
		`return await ${TOOLS}create({ every: "10m", maxIterations: 2, prompt: "tick" })`,
	);
	const before = await listed();
	answering();
	assert.equal(await runNow(id), true);
	await asked(1);
	assert.match(got[0]!, new RegExp(`\\[scheduled ${id}\\] tick`));
	await pause(300);
	assert.deepEqual(await listed(), before);
	await setOff(id, true);
	answering();
	assert.equal(await runNow(id), true);
	await asked(2);
	await pause(300);
	assert.deepEqual(await listed(), [{ ...before[0]!, off: true }]);
	await setOff(id, false);
	got = [];
	await later(11);
	assert.equal(got.length, 1);
	assert.match(got[0]!, / 1\/2\] tick/);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
	assert.equal(await runNow(id), false, "one that is gone");
});

it("starts one turn for a press sent again, also once that turn is over", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ every: "10m", prompt: "tick" })`);
	answering();
	assert.deepEqual(await Promise.all([runNow(id, "one"), runNow(id, "one")]), [true, true]);
	await asked(1);
	await pause(300);
	assert.equal(await runNow(id, "one"), true);
	await pause(300);
	assert.equal(got.length, 1);
	assert.equal(await runNow(id, "two"), true);
	await asked(2);
	await pause(300);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
});

it("starts no second turn while the first runs, or waits behind another", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ every: "10m", prompt: "tick" })`);
	const end = answering(true);
	assert.deepEqual((await Promise.all([runNow(id), runNow(id)])).toSorted(), [false, true]);
	await asked(1);
	assert.equal(await runNow(id), false);
	end();
	await pause(300);
	assert.equal(got.length, 1);

	got = [];
	const free = answering(true);
	const busy = h.ask("something else", context);
	await asked(1);
	assert.equal(await runNow(id), true);
	assert.equal(await runNow(id), false);
	await pause(300);
	assert.equal(got.length, 1, "it waits");
	free();
	await busy;
	await asked(2);
	assert.match(got[1]!, /\] tick/);
	await pause(300);
	assert.equal(got.length, 2);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
});

it("makes one turn of a press and a planned time that fall together", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ every: "10m", prompt: "tick" })`);
	const now = Date.now;
	// Due, and its timer not awake yet: the planned one is the turn.
	Date.now = () => now() + 10 * MIN + 1000;
	assert.equal(await runNow(id), false);
	await later(0);
	assert.equal(got.length, 1);
	assert.equal((await listed())[0]?.fires, 1);

	// Half a minute ahead: the press is the turn, and the planned time after it comes.
	got = [];
	await later(9.5);
	assert.deepEqual(got, []);
	assert.equal(await runNow(id), true);
	await asked(1);
	await pause(300);
	await later(1);
	assert.equal(got.length, 1);
	assert.equal((await listed())[0]?.fires, 1);
	await later(10);
	assert.equal(got.length, 2);
	assert.equal((await listed())[0]?.fires, 2);

	// Well ahead: both.
	got = [];
	await later(5);
	assert.equal(await runNow(id), true);
	await asked(1);
	await pause(300);
	await later(5);
	assert.equal(got.length, 2);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
});

it("skips a planned time while a press made well before it still waits", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ every: "10m", prompt: "tick" })`);
	const rows = () =>
		h.host.root(async (ctx) => {
			const shown = await ctx.get(SessionSchedules, { session: h.session });
			return until(shown.schedules!, () => true, ctx);
		}, context);
	const [before] = await rows();
	answering(true);
	const busy = h.ask("something else", context).catch(() => undefined);
	await asked(1);
	assert.equal(await runNow(id), true);
	const now = Date.now;
	Date.now = () => now() + 11 * MIN;
	got = [];
	const free = answering(true);
	await h.restart(context);
	await h.harness(context);
	await busy;
	await asked(1);
	await pause(500);
	assert.equal((await rows())[0]?.nextAt, before!.nextAt, "kept until the press has had its turn");
	free();
	await asked(2);
	await pause(500);
	await later(1);
	const [row] = await rows();
	assert.equal(row?.nextAt, before!.nextAt + 10 * MIN, "the time passed");
	assert.equal(row?.fires, 0);
	assert.equal(got.length, 2);
	await script(`return await ${TOOLS}cancel({ id: "${id}" })`);
});

it("sends what a Stop left waiting with the next press or planned time, as one turn", async () => {
	const { id } = await script<{ id: string }>(`return await ${TOOLS}create({ in: "10m", prompt: "once" })`);
	await later(9.5);
	/** Presses while the agent is at work, then stops it. */
	const stopped = async () => {
		got = [];
		answering(true);
		const busy = h.ask("something else", context);
		await asked(1);
		assert.equal(await runNow(id), true);
		const { durable } = await h.harness(context);
		await (await durable.conversation(ROOT_CONVERSATION_ID, context))!.abort(context);
		await busy;
		got = [];
		await pause(300);
		assert.deepEqual(got, []);
	};
	await stopped();
	answering();
	assert.equal(await runNow(id), true);
	await asked(1);
	await pause(300);
	assert.equal(got.length, 1);
	await stopped();
	await later(1);
	assert.equal(got.length, 1);
	assert.match(got[0]!, /\] once/);
	assert.deepEqual(await list(), []);
});

const make = async (args: string) => (await script<{ id: string }>(`return await ${TOOLS}create(${args})`)).id;
/** The list as people see it, also while the agent is at work. */
const rowsNow = () =>
	h.host.root(async (ctx) => {
		const shown = await ctx.get(SessionSchedules, { session: h.session });
		return [...(await until(shown.schedules!, () => true, ctx))];
	}, context);
const cancel = (id: string) => script(`return await ${TOOLS}cancel({ id: "${id}" })`);
/** Answers each request with an error no retry follows, once the returned function is called. */
function failing(): () => void {
	const held = Promise.withResolvers<void>();
	h.respond(
		Array.from({ length: 4 }, () => async (request: { messages: readonly Message[] }, { signal }: StreamOptions) => {
			got.push(lastUser(request.messages));
			signal?.addEventListener("abort", () => held.resolve());
			await held.promise;
			return fauxAssistantMessage("", { stopReason: "error", errorMessage: "invalid api key" });
		}) as never,
	);
	return held.resolve;
}
/** Lets `minutes` pass over a restart whose resumed run asks what was set to answer before. */
async function passed(minutes: number): Promise<void> {
	got = [];
	const now = Date.now;
	Date.now = () => now() + minutes * MIN;
	await h.restart(context);
	await h.harness(context);
	await asked(1);
	await pause(500);
}
const stopAgent = async () => {
	const { durable } = await h.harness(context);
	await (await durable.conversation(ROOT_CONVERSATION_ID, context))!.abort(context);
	await pause(300);
};

// One that failed leaves the agent at work, which would hold up the next.
afterEach(async () => {
	await stopAgent();
	await h.host.root(async (ctx) => {
		const shown = await ctx.get(SessionSchedules, { session: h.session });
		for (const { id } of await until(shown.schedules!, () => true, ctx)) await shown.cancel!({ id }, ctx);
	}, context);
});

for (const [name, args] of [
	["a one-time reminder", '{ in: "10m", prompt: "remind" }'],
	["a repeat's time", '{ every: "10m", prompt: "remind" }'],
] as const)
	for (const end of ["well", "failed", "stopped"] as const)
		it(`keeps ${name} until the run by hand that stands for it has ended (${end})`, async () => {
			const id = await make(args);
			await later(9.5);
			answering(true);
			assert.equal(await runNow(id), true);
			await asked(1);
			const finish = end === "failed" ? failing() : answering(true);
			await passed(1);
			assert.equal((await rowsNow()).find((row) => row.id === id)?.fires, 0, "kept");
			assert.equal(await runNow(id), false);
			// Over one more restart.
			const free = end === "failed" ? failing() : answering(true);
			await passed(1);
			finish();
			free();
			if (end === "stopped") await stopAgent();
			await pause(500);
			assert.equal(got.length, 1);
			got = [];
			await later(1);
			assert.equal(got.length, end === "well" ? 0 : 1);
			if (end !== "well") assert.match(got[0]!, /\] remind/);
			got = [];
			await later(1);
			assert.deepEqual(got, [], "once");
			const row = (await rowsNow()).find((row) => row.id === id);
			assert.equal(row?.fires, args.includes("every") ? (end === "well" ? 0 : 1) : undefined);
			if (row !== undefined) await cancel(id);
		});

it("delivers a one-time reminder whose run by hand still waited at its time and was left by a Stop", async () => {
	const id = await make('{ in: "10m", prompt: "remind" }');
	answering(true);
	const busy = h.ask("something else", context).catch(() => undefined);
	await asked(1);
	assert.equal(await runNow(id), true);
	answering(true);
	await passed(11);
	await stopAgent();
	await busy;
	got = [];
	await later(1);
	assert.equal(got.length, 1);
	assert.match(got[0]!, /\] remind/);
	assert.deepEqual(await rowsNow(), []);
});

it("goes on with a repeat's times after a Stop left one of them waiting", async () => {
	const id = await make('{ every: "10m", prompt: "tick" }');
	answering(true);
	const busy = h.ask("something else", context).catch(() => undefined);
	await asked(1);
	answering(true);
	await passed(11);
	assert.equal((await rowsNow())[0]?.fires, 1, "sent, and waits for the agent");
	await stopAgent();
	await busy;
	got = [];
	await later(10);
	assert.equal(got.length, 1);
	assert.match(got[0]!, /\] tick/);
	assert.equal((await rowsNow())[0]?.fires, 2);
	await cancel(id);
});

for (const end of ["well", "failed"] as const)
	it(`runs one by hand again right after the run that stood for its time ended (${end})`, async () => {
		const id = await make('{ every: "10m", prompt: "tick" }');
		await later(9.5);
		answering(true);
		assert.equal(await runNow(id), true);
		await asked(1);
		const finish = end === "failed" ? failing() : answering(true);
		await passed(1);
		assert.equal(await runNow(id), false, "it runs");
		finish();
		await pause(300);
		assert.equal((await rowsNow())[0]?.fires, 0, "its timer has not looked yet");
		got = [];
		answering();
		assert.equal(await runNow(id), true);
		await asked(1);
		await pause(300);
		await later(1);
		assert.equal(got.length, 1, "the planned time makes no turn of its own");
		assert.equal((await rowsNow())[0]?.fires, 0);
		await cancel(id);
	});

it("sends nothing more of one cancelled while its time waits for a run by hand to end", async () => {
	const id = await make('{ in: "10m", prompt: "remind" }');
	await later(9.5);
	answering(true);
	assert.equal(await runNow(id), true);
	await asked(1);
	answering(true);
	await passed(1);
	await h.host.root(async (ctx) => {
		await (await ctx.get(SessionSchedules, { session: h.session })).cancel!({ id }, ctx);
	}, context);
	await stopAgent();
	got = [];
	await later(1);
	assert.deepEqual(got, []);
	assert.equal((await h.harness(context)).durable.wake().at, undefined, "its timer ended");
});

it("makes no second turn for a time a run by hand waited over, once that run ended well", async () => {
	const id = await make('{ every: "10m", prompt: "remind" }');
	answering(true);
	const busy = h.ask("something else", context).catch(() => undefined);
	await asked(1);
	assert.equal(await runNow(id), true);
	const free = answering(true);
	await passed(11);
	free();
	await busy;
	await asked(2);
	await pause(500);
	await later(1);
	assert.equal(got.length, 2);
	assert.equal((await rowsNow())[0]?.fires, 0);
	await cancel(id);
});

it("makes up the times missed after the one a run by hand stood for", async () => {
	const at = new Date(Date.now() + 5 * MIN);
	const daily = `{ cron: "${at.getUTCMinutes()} ${at.getUTCHours()} * * *", tz: "UTC", prompt: "remind" }`;
	for (const [args, away] of [
		['{ every: "10m", prompt: "remind" }', 45],
		[daily, 3 * 1440 + 5],
	] as const) {
		const id = await make(args);
		const { nextAt } = (await rowsNow())[0]!;
		await later((nextAt - Date.now()) / MIN - 0.5);
		answering();
		assert.equal(await runNow(id), true);
		await asked(1);
		await pause(300);
		got = [];
		await later(away);
		assert.equal(got.length, 1, args);
		assert.equal((await rowsNow())[0]?.fires, 1);
		got = [];
		await cancel(id);
	}
});
