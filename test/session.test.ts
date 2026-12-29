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
import { fauxAssistantMessage, fauxToolCall, type Message } from "@earendil-works/pi-roam/v1/worker";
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
