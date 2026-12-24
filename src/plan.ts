// When a schedule fires: a create request checked, and each next slot.
import { nextCronAt, parseCron } from "./cron.ts";

/** Neither `every` (milliseconds) nor `cron`: once. A cron schedule always has its zone `tz`. */
export type Timing = { every?: number; cron?: string; tz?: string; maxIterations?: number; cancelOnMessage?: true };
export type ScheduleRequest = {
	readonly in?: string;
	readonly every?: string;
	readonly cron?: string;
	readonly tz?: string;
	readonly maxIterations?: number;
	readonly cancelOnMessage?: boolean;
};

const MIN_MS = 60_000;
const MAX_MS = 366 * 86_400_000;
export const DURATION_RANGE = "1m to 366d";
const UNITS: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** `30m`, `2h`, `1d` in milliseconds; `undefined` outside one minute to 366 days. */
export function parseDuration(text: string): number | undefined {
	const match = /^(\d+(?:\.\d+)?)([smhd])$/i.exec(text.trim());
	if (match === null) return undefined;
	const ms = Math.round(Number(match[1]) * UNITS[match[2]!.toLowerCase()]!);
	return ms >= MIN_MS && ms <= MAX_MS ? ms : undefined;
}

/** The schedule `request` asks for and when it first fires after `now`; throws an Error naming what is wrong. */
export function planSchedule(request: ScheduleRequest, now: number): { firstAt: number; timing: Timing } {
	const { every, cron, tz, maxIterations, cancelOnMessage } = request;
	if ([request.in, every, cron].filter((value) => value !== undefined).length !== 1)
		throw new Error("Give exactly one of in, every or cron");
	if (tz !== undefined && cron === undefined) throw new Error("tz applies only to cron");
	if (cancelOnMessage === true && request.in === undefined) throw new Error("cancelOnMessage applies only to in");
	if (maxIterations !== undefined && request.in !== undefined)
		throw new Error("maxIterations applies only to every or cron");
	const ends: Timing = {
		...(maxIterations === undefined ? {} : { maxIterations }),
		...(cancelOnMessage === true ? { cancelOnMessage } : {}),
	};
	if (cron !== undefined) {
		const parsed = parseCron(cron, tz);
		const firstAt = nextCronAt(parsed, now);
		if (firstAt === undefined) throw new Error(`cron ${parsed.fields} matches no date`);
		return { firstAt, timing: { cron: parsed.fields, tz: parsed.tz, ...ends } };
	}
	const duration = (request.in ?? every)!;
	const ms = parseDuration(duration);
	if (ms === undefined) throw new Error(`${duration} is not a duration from ${DURATION_RANGE}, such as 30m, 2h or 1d`);
	return { firstAt: now + ms, timing: { ...(every === undefined ? {} : { every: ms }), ...ends } };
}

/** The slot after `slot` and after `now`, so slots missed while Pi was off don't pile up; `undefined`: none left. */
export function followingAt(timing: Timing, slot: number, now: number): number | undefined {
	if (timing.cron !== undefined) return nextCronAt(parseCron(timing.cron, timing.tz), Math.max(now, slot));
	if (timing.every === undefined) return undefined;
	return slot + Math.max(1, Math.ceil((now - slot + 1) / timing.every)) * timing.every;
}
