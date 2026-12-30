// The list in the real page, on a desktop and a phone: opened from a session's "+", read, one schedule turned off and on, and
// one cancelled.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	person,
	SHOTS,
	TEST_MODEL_PROVIDER,
	targetPath,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SessionSchedules } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLUGINS = [ROOT, TEST_MODEL_PROVIDER];
const CODE = `const create = (args) => tools.beowulf__schedule__tools__create(args);
await create({ every: "2h", maxIterations: 5, prompt: "Check the deploy" });
return await create({ cron: "0 9 * * 1-5", tz: "Europe/Berlin", prompt: "Summarize " + "the open issues ".repeat(60) })`;

const ANSWER = "Both are set, and here is a long answer that goes on for a while. ".repeat(3);

/** Opens the list of a session whose agent set two schedules; says something to it. */
async function openList({ server, browser, open }: OpenedPage, code = CODE, provide = testModelProvider) {
	const by = await owner(server, context);
	const path = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const script = [callAnswer("codemode", { code }), ANSWER];
		const provider = await provide(server, { workspace: pi, by, script }, ctx);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const args = {
			workspace: pi,
			name: "Shop",
			input: { model },
			by: { kind: "person", person: by.person },
		} as const;
		const { workspace } = await makeWorkspace(things, SessionWorkspace, args, ctx);
		return { pi, session: workspace };
	}, context);
	const client = await server.client(by, context);
	const say = (text: string) =>
		client.root(async (ctx: Ctx) => {
			const { session } = path;
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			const main = (await until(agent.main, (key) => key !== null, within("its conversation", ctx)))!;
			const talk = await ctx.get(AgentConversation, { session: session as never, conversation: main });
			await withTicks(talk, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
		}, context);
	await say("Go.");
	await open(targetPath([path.pi, path.session], { kind: "workspace", workspace: path.session }));
	await browser.click("[data-coding-add]");
	await browser.click('[data-coding-add-item="beowulf.schedule.list"]');
	await browser.wait('document.querySelectorAll("[data-schedule]").length === 2');
	await browser.wait("document.getAnimations().every(({ playState }) => playState !== 'running')");
	return { say, session: path.session };
}

for (const [name, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const)
	it(`lists what is scheduled and cancels one (${name})`, async () => {
		const page = await openPage({ plugins: PLUGINS, as: owner, viewport }, context);
		const { browser } = page;
		try {
			await openList(page);
			await browser.screenshot(join(SHOTS, `${name}-schedules.png`));
			const text = await browser.text("[data-schedules]");
			for (const part of [
				"Check the deploy",
				"every 2 h · sent 0 of 5",
				"Monday to Friday at 09:00 (Europe/Berlin)",
				"Next ",
			])
				assert.ok(text.includes(part), `${part}: ${text}`);
			assert.ok(
				await browser.evaluate(
					'[...document.querySelectorAll("[data-schedules], [data-schedule]")].every((e) => e.scrollWidth <= e.clientWidth)',
				),
				"no sideways scroll",
			);
			if (viewport.phone) {
				const vietnamese = { userAgent: "test", acceptLanguage: "vi" };
				await browser.call("Emulation.setUserAgentOverride", vietnamese);
				await browser.evaluate('dispatchEvent(new Event("languagechange"))');
				await browser.wait('document.querySelector("[data-schedules]").textContent.includes("Lần tới")');
				const translated = await browser.text("[data-schedules]");
				for (const part of ["mỗi 2 giờ · đã gửi 0/5 lần", "thứ Hai đến thứ Sáu lúc 09:00 (Europe/Berlin)", "Hủy"])
					assert.ok(translated.includes(part), `${part}: ${translated}`);
				await browser.screenshot(join(SHOTS, `${name}-vietnamese.png`));
				await browser.call("Emulation.setUserAgentOverride", { ...vietnamese, acceptLanguage: "en" });
				await browser.evaluate('dispatchEvent(new Event("languagechange"))');
				await browser.wait('document.querySelector("[data-schedules]").textContent.includes("Next")');
				assert.ok(
					await browser.evaluate(
						'[...document.querySelectorAll("[data-schedules] button")].every((e) => e.getBoundingClientRect().height >= 44)',
					),
					"a finger's targets",
				);
			}
			await browser.click('[data-schedules] button[aria-label="Cancel: Check the deploy"]');
			await browser.wait('document.querySelectorAll("[data-schedule]").length === 1');
			assert.doesNotMatch(await browser.text("[data-schedules]"), /Check the deploy/);
			// Past the pause after a press.
			await new Promise((resolve) => setTimeout(resolve, 1000));
			await browser.click("[data-schedules] button");
			await browser.wait('document.querySelector("[data-schedules]").textContent.includes("Nothing is scheduled")');
			await browser.screenshot(join(SHOTS, `${name}-none.png`));
		} finally {
			await page.close(context);
		}
	});

it("turns a repeating one off and on at 380 px, a double click once", async () => {
	const page = await openPage(
		{ plugins: PLUGINS, as: owner, viewport: { width: 380, height: 844, phone: true } },
		context,
	);
	const { browser } = page;
	const control = '[data-schedules] [role="switch"][aria-label="Run: Check the deploy"]';
	const is = (on: boolean) => `document.querySelector('${control}').getAttribute("aria-checked") === "${on}"`;
	const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
	try {
		await openList(page);
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-schedules] [role=\"switch\"]').length"), 2);
		assert.ok(await browser.evaluate(is(true)));
		await browser.click(control);
		await browser.wait(is(false));
		// The second click of a slow double click, after the first one's answer.
		await browser.evaluate(`document.querySelector('${control}').click()`);
		await pause(500);
		assert.ok(await browser.evaluate(is(false)), "still off");
		assert.match(await browser.text("[data-schedules]"), /Off, if turned on: .*every 2 h/);
		await browser.screenshot(join(SHOTS, "380-off.png"));
		assert.ok(
			await browser.evaluate(
				'[...document.querySelectorAll("[data-schedules], [data-schedule]")].every((e) => e.scrollWidth <= e.clientWidth)',
			),
			"no sideways scroll",
		);
		assert.ok(
			await browser.evaluate(
				"[...document.querySelectorAll('[data-schedules] [role=\"switch\"]')].every((e) => { const { width, height } = e.getBoundingClientRect(); return width >= 44 && height >= 44; })",
			),
			"a finger's targets",
		);
		await pause(800);
		await browser.click(control);
		await browser.wait(is(true));
		assert.doesNotMatch(await browser.text("[data-schedules]"), /Off, if turned on/);
	} finally {
		await page.close(context);
	}
});

it("takes no press on another switch or a Cancel right after one on a switch", async () => {
	const page = await openPage(
		{ plugins: PLUGINS, as: owner, viewport: { width: 380, height: 844, phone: true } },
		context,
	);
	const { browser } = page;
	const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
	const states = () =>
		browser.evaluate<string[]>(
			"[...document.querySelectorAll('[data-schedules] [role=\"switch\"]')].map((e) => e.getAttribute('aria-checked')).sort()",
		);
	try {
		await openList(page);
		// All in one go, before the page draws again: every press falls within the pause.
		await browser.evaluate(`(() => {
			const switches = [...document.querySelectorAll('[data-schedules] [role="switch"]')];
			const cancels = [...document.querySelectorAll("[data-schedules] button")];
			for (const each of [...switches, ...cancels]) each.click();
		})()`);
		await browser.wait("document.querySelector('[data-schedules] [aria-checked=\"false\"]') !== null");
		await pause(1000);
		assert.deepEqual(await states(), ["false", "true"]);
		assert.equal(await browser.evaluate('document.querySelectorAll("[data-schedule]").length'), 2);
		// Once the switch's call is back, Cancel is no longer busy: only the pause holds it.
		const took = await browser.evaluate<number>(`(async () => {
			const control = document.querySelector('[data-schedules] [role="switch"]');
			const cancel = document.querySelector("[data-schedules] button");
			const was = control.getAttribute("aria-checked");
			const start = performance.now();
			control.click();
			while (
				performance.now() - start < 5000 &&
				(control.getAttribute("aria-checked") === was ||
					cancel.disabled ||
					cancel.getAttribute("aria-disabled") === "true")
			)
				await new Promise((resolve) => setTimeout(resolve, 5));
			cancel.click();
			return performance.now() - start;
		})()`);
		assert.ok(took < 700, `Cancel was pressed too late to tell: ${took} ms`);
		await pause(1000);
		assert.equal(await browser.evaluate('document.querySelectorAll("[data-schedule]").length'), 2);
		await browser.click("[data-schedules] button");
		await browser.wait('document.querySelectorAll("[data-schedule]").length === 1');
	} finally {
		await page.close(context);
	}
});

const TWINS = `const create = (args) => tools.beowulf__schedule__tools__create(args);
await create({ every: "2h", prompt: "Look at one" });
return await create({ every: "2h", prompt: "Look at two" })`;

it("cancels one schedule with a double click, though the next one's Cancel moves under the pointer", async () => {
	const page = await openPage({ plugins: PLUGINS, as: owner, viewport: DESKTOP }, context);
	const { browser } = page;
	const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
	const rows = () => browser.evaluate<number>('document.querySelectorAll("[data-schedule]").length');
	try {
		await openList(page, TWINS);
		const { x, y, first } = await browser.evaluate<{ x: number; y: number; first: string }>(`(() => {
			const cancel = document.querySelector("[data-schedules] button");
			const { left, top, width, height } = cancel.getBoundingClientRect();
			return { x: left + width / 2, y: top + height / 2, first: cancel.getAttribute("aria-label") };
		})()`);
		const press = async (clickCount: number) => {
			const at = { x, y, button: "left", clickCount };
			await browser.call("Input.dispatchMouseEvent", { ...at, type: "mousePressed" });
			await browser.call("Input.dispatchMouseEvent", { ...at, type: "mouseReleased" });
		};
		const start = performance.now();
		await press(1);
		while ((await rows()) === 2 && performance.now() - start < 5000) await pause(5);
		assert.equal(await rows(), 1);
		const under = await browser.evaluate<string | null>(
			`document.elementFromPoint(${x}, ${y})?.closest("button")?.getAttribute("aria-label") ?? null`,
		);
		await press(2);
		const took = performance.now() - start;
		assert.ok(took < 700, `the second press came too late to tell: ${took} ms`);
		assert.match(under ?? "", /^Cancel: Look at /);
		assert.notEqual(under, first);
		await pause(1000);
		assert.equal(await rows(), 1, "the other one is still scheduled");
		await browser.click("[data-schedules] button");
		await browser.wait('document.querySelectorAll("[data-schedule]").length === 0');
	} finally {
		await page.close(context);
	}
});

/** The last version without the switch. */
const BEFORE = "ed3a205d27c94a1b06647a296bc4a0a0a193360d";

it("comes back without a reload when the switch is loaded under an open list and its running session", async () => {
	const dir = mkdtempSync(join(tmpdir(), "schedule-update-"));
	const plugin = join(dir, "schedule-roam");
	mkdirSync(plugin);
	const tar = execFileSync("git", ["-C", ROOT, "archive", BEFORE]);
	execFileSync("tar", ["-x", "-C", plugin], { input: tar });
	rmSync(join(plugin, "test"), { recursive: true });
	try {
		const page = await openPage(
			{ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, ownServer: "it applies an update" },
			context,
		);
		const { browser, server } = page;
		const ids = () =>
			browser.evaluate<string[]>(
				'[...document.querySelectorAll("[data-schedule]")].map((e) => e.dataset.schedule).sort()',
			);
		const switches = "document.querySelectorAll('[data-schedules] [role=\"switch\"]').length";
		try {
			await openList(page);
			assert.equal(await browser.evaluate(switches), 0);
			const before = await ids();
			await browser.evaluate("void (window.sameDocument = true)");
			for (const file of execFileSync("git", ["-C", ROOT, "ls-files"], { encoding: "utf8" }).trim().split("\n"))
				if (!file.startsWith("test/")) cpSync(join(ROOT, file), join(plugin, file));
			const applied = await server.apply(context);
			assert.equal(applied.stopped, undefined);
			const end = Date.now() + 45_000;
			while ((await browser.evaluate<number>(switches)) !== 2 && Date.now() < end)
				await new Promise((resolve) => setTimeout(resolve, 100));
			await browser.screenshot(join(SHOTS, "after-update.png"));
			assert.equal(await browser.evaluate(switches), 2, `the page says: ${await browser.text("body")}`);
			assert.equal(await browser.evaluate("window.sameDocument"), true, "no reload");
			assert.deepEqual(await ids(), before);
			// Answered by the session's worker: it runs the new version too.
			await browser.click('[data-schedules] [role="switch"]');
			await browser.wait("document.querySelector('[data-schedules] [aria-checked=\"false\"]') !== null");
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

it("gives a reader of the session the list without Cancel and switch", async () => {
	const page = await openPage(
		{
			plugins: PLUGINS,
			as: async (server, ctx) => {
				const pi = await server.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
				return person(server, { name: "Rea", in: [pi], role: "viewer" }, ctx);
			},
			viewport: DESKTOP,
		},
		context,
	);
	try {
		await openList(page);
		assert.equal(
			await page.browser.evaluate(
				'document.querySelectorAll("[data-schedules] button, [data-schedules] [role=switch]").length',
			),
			0,
		);
	} finally {
		await page.close(context);
	}
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const RUN = '[data-schedules] button[aria-label="Run now: Look at one"]';
const ROW = `document.querySelector('${RUN}').closest("[data-schedule]")`;
const SENT = `${ROW}.textContent.includes("Sent to the chat.")`;
type Browser = OpenedPage["browser"];
/** How many messages of the schedule the chat shows. */
const turns = (browser: Browser) =>
	browser.evaluate<number>("document.body.textContent.split(/\\[scheduled \\w+\\] Look at one/).length - 1");
const middle = (browser: Browser) =>
	browser.evaluate<{ x: number; y: number }>(
		`(() => { const r = document.querySelector('${RUN}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
	);
async function tap(browser: Browser, at: { x: number; y: number }, held = 0) {
	await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
	await pause(held);
	await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
const NARROW = { width: 380, height: 844, phone: true };

for (const [name, viewport] of [
	["1280", DESKTOP],
	["380", NARROW],
] as const)
	it(`runs one now, a double click once, though the page moves between the clicks (${name})`, async () => {
		const page = await openPage({ plugins: PLUGINS, as: owner, viewport }, context);
		const { browser } = page;
		try {
			await openList(page, TWINS);
			await browser.screenshot(join(SHOTS, `${name}-run-now.png`));
			let at = await middle(browser);
			const press = async (clickCount: number) => {
				if (viewport.phone) return tap(browser, at);
				for (const type of ["mousePressed", "mouseReleased"])
					await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount });
			};
			const start = performance.now();
			await press(1);
			await browser.wait(SENT);
			await press(2);
			// It may have hit what moved there, so once more where the button is now.
			at = await middle(browser);
			await press(1);
			const took = performance.now() - start;
			assert.ok(took < 700, `the second press came too late to tell: ${took} ms`);
			await pause(1500);
			assert.equal(await turns(browser), 1);
			// The second press asked nothing: refused by the worker, it would say so here.
			assert.ok(await browser.evaluate(SENT), "taken by the page");
			assert.equal(
				await browser.evaluate(`document.querySelectorAll('[data-schedules] [aria-checked="true"]').length`),
				2,
			);
			await browser.screenshot(join(SHOTS, `${name}-ran.png`));
			assert.ok(
				await browser.evaluate(
					'[...document.querySelectorAll("[data-schedules], [data-schedule]")].every((e) => e.scrollWidth <= e.clientWidth)',
				),
				"no sideways scroll",
			);
			// Both clicks in one go, too.
			const again = await middle(browser);
			await browser.evaluate(
				`(() => { const run = document.elementFromPoint(${again.x}, ${again.y}).closest("button"); run.click(); run.click(); })()`,
			);
			await pause(1500);
			assert.equal(await turns(browser), 2);
		} finally {
			await page.close(context);
		}
	});

it("runs one once while Enter is held, and again at a new Enter or Space", async () => {
	const page = await openPage({ plugins: PLUGINS, as: owner, viewport: DESKTOP }, context);
	const { browser } = page;
	try {
		await openList(page, TWINS);
		await browser.evaluate(`document.querySelector('${RUN}').focus()`);
		const send = (type: "keyDown" | "keyUp", key: "Enter" | " ", autoRepeat = false) =>
			browser.call("Input.dispatchKeyEvent", {
				type,
				key,
				code: key === " " ? "Space" : key,
				windowsVirtualKeyCode: key === " " ? 32 : 13,
				autoRepeat,
				...(type === "keyDown" ? { text: key === " " ? " " : "\r" } : {}),
			});
		for (const [index, key] of (["Enter", "Enter", " "] as const).entries()) {
			await send("keyDown", key);
			for (const end = performance.now() + 3000; performance.now() < end; await pause(50))
				await send("keyDown", key, true);
			await send("keyUp", key);
			await pause(1500);
			assert.equal(await turns(browser), index + 1, `${index}: ${key}`);
		}
	} finally {
		await page.close(context);
	}
});

it("sends once when the answer to a press is lost and it is pressed again", async () => {
	const page = await openPage({ plugins: PLUGINS, as: owner, viewport: DESKTOP }, context);
	const { browser } = page;
	try {
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `window.WebSocket = class extends WebSocket {
				send(data) {
					super.send(data);
					const text = typeof data === "string" ? data : new TextDecoder().decode(data);
					if (!window.losing || !text.includes(window.losing)) return;
					window.losing = undefined;
					window.lost = true;
					this.close();
				}
			}`,
		});
		await openList(page, TWINS);
		// The call is the first frame that names the schedule.
		await browser.evaluate(`window.losing = ${ROW}.dataset.schedule`);
		await browser.click(RUN);
		await browser.wait("window.lost === true");
		await browser.wait('document.body.textContent.includes("] Look at one")');
		await pause(1500);
		assert.equal(await browser.evaluate(SENT), false, "its answer was lost");
		await browser.click(RUN);
		await browser.wait(SENT);
		await pause(1500);
		assert.equal(await turns(browser), 1);
		await browser.click(RUN);
		await pause(1500);
		assert.equal(await turns(browser), 2, "a new press after an answer is a new one");
	} finally {
		await page.close(context);
	}
});

/** Pi's test model writing as slowly as a real one: its plugin's folder. Its own name is reserved for Pi's plugins. */
function slowModel(folder: string): string {
	const model = join(folder, "model");
	cpSync(TEST_MODEL_PROVIDER, model, { recursive: true });
	symlinkSync(join(ROOT, "node_modules"), join(folder, "node_modules"));
	for (const [name, from, to] of [
		["plugin.json", '"pi.test-model-provider"', '"beowulf.slow-model", "version": "0.0.0"'],
		["contract.ts", 'plugin("pi.test-model-provider")', 'plugin("beowulf.slow-model")'],
		[
			"worker.ts",
			"fauxProvider({ provider: FAUX_PROVIDER })",
			"fauxProvider({ provider: FAUX_PROVIDER, tokensPerSecond: 18 })",
		],
	] as const) {
		const text = readFileSync(join(model, name), "utf8");
		assert.equal(text.split(from).length, 2, name);
		writeFileSync(join(model, name), text.replace(from, to));
	}
	return model;
}

it("runs one at the first tap at 380 px, however long the finger stays, also while an answer is written", async () => {
	const folder = mkdtempSync(join(tmpdir(), "schedule-slow-"));
	try {
		const model = slowModel(folder);
		const { FauxModelProvider } = await import(join(model, "contract.ts"));
		const provide: typeof testModelProvider = (server, { workspace, by, script }, ctx) =>
			server.host.root(async (c) => {
				const args = {
					workspace,
					name: "Slow",
					input: { script: [...script!] },
					by: { kind: "person", person: by.person },
				} as const;
				return (await makeThing(await c.get(Things, {}), FauxModelProvider, args, c)).thing as never;
			}, ctx);
		const page = await openPage(
			{ plugins: [ROOT, model], as: owner, viewport: NARROW, ownServer: "a model of its own" },
			context,
		);
		const { browser } = page;
		// The answers written out so far, in letters.
		const written = () => browser.evaluate<number>("document.body.textContent.length");
		const quiet = async () => {
			for (let last = -1, same = 0; same < 8; last = await written()) {
				await pause(150);
				same = (await written()) === last ? same + 1 : 0;
			}
		};
		try {
			const { say } = await openList(page, TWINS, provide);
			let sent = 0;
			for (const isWriting of [false, true])
				for (const held of [50, 100, 200]) {
					await quiet();
					if (isWriting) {
						await say(`Talk ${held}.`);
						await browser.wait(`document.body.textContent.includes("Talk ${held}.")`);
						const before = await written();
						while ((await written()) < before + 20) await pause(20);
					}
					const letters = await written();
					await tap(browser, await middle(browser), held);
					await browser.wait(SENT);
					if (isWriting) {
						await pause(200);
						assert.ok((await written()) > letters, "still written");
					}
					sent += 1;
					// Over the first run, and the one behind it.
					await browser.wait(
						`document.body.textContent.split(/\\[scheduled \\w+\\] Look at one/).length - 1 === ${sent}`,
					);
					await quiet();
					assert.equal(await turns(browser), sent, `held ${held} ms, ${isWriting ? "while writing" : "at rest"}`);
				}
		} finally {
			await page.close(context);
		}
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});

it("refuses a run by hand, on the server too, to who may only read the session", async () => {
	const page = await openPage({ plugins: PLUGINS, as: owner, viewport: DESKTOP }, context);
	const { browser, server } = page;
	try {
		const { session } = await openList(page, TWINS);
		const id = await browser.evaluate<string>(`${ROW}.dataset.schedule`);
		const run = (who: Awaited<ReturnType<typeof person>>) =>
			server.client(who, context).then((client) =>
				client.root(async (ctx) => {
					const shown = await ctx.get(SessionSchedules, { session: session as never });
					await until(shown.schedules!, (rows) => rows.length === 2, within("the list", ctx));
					// As a page that leaves its missing tick aside would ask.
					return (shown as unknown as Required<typeof shown>).runNow({ id, press: "one" }, ctx);
				}, context),
			);
		const reader = await person(server, { name: "Rea", in: [session as never], role: "viewer" }, context);
		await assert.rejects(run(reader), /runNow/);
		await pause(1000);
		assert.equal(await turns(browser), 0);
		assert.deepEqual(await run(await owner(server, context)), { sent: true });
		await pause(1000);
		assert.equal(await turns(browser), 1);
	} finally {
		await page.close(context);
	}
});
