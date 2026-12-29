// The list in the real page, on a desktop and a phone: opened from a session's "+", read, one schedule turned off and on, and
// one cancelled.
import assert from "node:assert/strict";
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
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLUGINS = [ROOT, TEST_MODEL_PROVIDER];
const CODE = `const create = (args) => tools.beowulf__schedule__tools__create(args);
await create({ every: "2h", maxIterations: 5, prompt: "Check the deploy" });
return await create({ cron: "0 9 * * 1-5", tz: "Europe/Berlin", prompt: "Summarize " + "the open issues ".repeat(60) })`;

/** Opens the list of a session whose agent set two schedules. */
async function openList({ server, browser, open }: OpenedPage) {
	const by = await owner(server, context);
	const path = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const script = [callAnswer("codemode", { code: CODE }), "Both are set."];
		const provider = await testModelProvider(server, { workspace: pi, by, script }, ctx);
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
	await (await server.client(by, context)).root(async (ctx: Ctx) => {
		const { session } = path;
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("its conversation", ctx)))!;
		const talk = await ctx.get(AgentConversation, { session: session as never, conversation: main });
		await withTicks(talk, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	}, context);
	await open(targetPath([path.pi, path.session], { kind: "workspace", workspace: path.session }));
	await browser.click("[data-coding-add]");
	await browser.click('[data-coding-add-item="beowulf.schedule.list"]');
	await browser.wait('document.querySelectorAll("[data-schedule]").length === 2');
	await browser.wait("document.getAnimations().every(({ playState }) => playState !== 'running')");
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
