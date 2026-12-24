import assert from "node:assert/strict";
import { it } from "node:test";
import { followingAt, parseDuration, planSchedule } from "../src/plan.ts";

const MIN = 60_000;

it("reads durations from a minute to 366 days", () => {
	assert.equal(parseDuration("30m"), 30 * MIN);
	assert.equal(parseDuration("1.5h"), 90 * MIN);
	for (const bad of ["30s", "367d", "5", "soon", ""]) assert.equal(parseDuration(bad), undefined, bad);
});

it("plans each kind, and refuses what doesn't go together", () => {
	assert.deepEqual(planSchedule({ in: "30m", cancelOnMessage: true }, 0), {
		firstAt: 30 * MIN,
		timing: { cancelOnMessage: true },
	});
	assert.deepEqual(planSchedule({ every: "2h", maxIterations: 3 }, 0), {
		firstAt: 120 * MIN,
		timing: { every: 120 * MIN, maxIterations: 3 },
	});
	const cron = planSchedule({ cron: "0 9 * * *", tz: "Asia/Ho_Chi_Minh" }, Date.UTC(2026, 0, 1));
	assert.equal(new Date(cron.firstAt).toISOString(), "2026-01-01T02:00:00.000Z");
	assert.equal(cron.timing.cron, "0 9 * * *");
	assert.throws(() => planSchedule({}, 0), /exactly one/);
	assert.throws(() => planSchedule({ in: "1h", every: "1h" }, 0), /exactly one/);
	assert.throws(() => planSchedule({ in: "1h", maxIterations: 2 }, 0), /maxIterations/);
	assert.throws(() => planSchedule({ every: "1h", cancelOnMessage: true }, 0), /cancelOnMessage/);
	assert.throws(() => planSchedule({ cron: "0 0 31 2 *" }, 0), /matches no date/);
	assert.throws(() => planSchedule({ in: "soon" }, 0), /not a duration/);
});

it("skips the slots missed", () => {
	assert.equal(followingAt({ every: 10 }, 100, 100), 110);
	assert.equal(followingAt({ every: 10 }, 100, 99), 110);
	assert.equal(followingAt({ every: 10 }, 100, 135), 140);
	assert.equal(followingAt({}, 100, 135), undefined);
});
