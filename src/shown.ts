// A session's schedules served to people, from its worker. The tools are the main conversation's, so its are all there are.
import type { FacetHost, JsonObject, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { until } from "@earendil-works/pi-roam/v1";
import {
	admitBySessionAccess,
	type ConversationDocToken,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type ScheduleRow, SessionSchedules } from "../contract.ts";
import { removeSchedule, runSchedule, type Schedule, Schedules, SwitchedOff, switchSchedule } from "./timer.ts";

export function serveSchedules(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SessionSchedules,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			self.retryOn(harness);
			const follow = <T extends JsonObject>(token: ConversationDocToken<T>) =>
				self.follow<OpenHarness, Readonly<T>>(harness, async ({ durable }, observer, ctx) => {
					const observe = () => durable.observeDoc(token, ROOT_CONVERSATION_ID, observer, ctx);
					const observed = await observe();
					if (observed !== undefined) return observed;
					// Not made before the first schedule; an observer needs one to follow.
					await durable.commit(async (tx) => {
						await tx.doc(token, ROOT_CONVERSATION_ID);
					}, ctx);
					return (await observe())!;
				});
			const doc = follow(Schedules);
			const switched = follow(SwitchedOff);
			return {
				schedules: () => self.derive([doc], ([{ schedules }]) => schedules.map(shown)),
				off: () => self.derive([switched], ([{ ids }]) => [...ids]),
				cancel: async ({ id }, ctx) => {
					const { durable } = (await until(harness, (open) => open !== undefined, ctx))!;
					// One that is gone already is as the person wants it.
					await durable.commit(async (tx) => {
						await removeSchedule(tx, ROOT_CONVERSATION_ID, id);
					}, ctx);
					return null;
				},
				setOff: async (change, ctx) => {
					const { durable } = (await until(harness, (open) => open !== undefined, ctx))!;
					await durable.commit((tx) => switchSchedule(tx, ROOT_CONVERSATION_ID, change, Date.now()), ctx);
					return {};
				},
				runNow: async (press, ctx) => {
					const { durable } = (await until(harness, (open) => open !== undefined, ctx))!;
					const conversation = (await durable.conversation(ROOT_CONVERSATION_ID, ctx))!;
					return { sent: await durable.commit((tx) => runSchedule(tx, conversation, press, Date.now()), ctx) };
				},
			};
		},
		{ admit: admitBySessionAccess(SessionSchedules) },
	);
}

const shown = ({ id, prompt, nextAt, fires, every, cron, tz, maxIterations }: Schedule): ScheduleRow => ({
	id,
	prompt,
	nextAt: nextAt as ScheduleRow["nextAt"],
	fires,
	...(every === undefined ? {} : { every }),
	...(cron === undefined ? {} : { cron }),
	...(tz === undefined ? {} : { tz }),
	...(maxIterations === undefined ? {} : { maxIterations }),
});
