// A session's schedules served to people, from its worker. The tools are the main conversation's, so its are all there are.
import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { until } from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type ScheduleRow, SessionSchedules } from "../contract.ts";
import { removeSchedule, type Schedule, Schedules } from "./timer.ts";

export function serveSchedules(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SessionSchedules,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			self.retryOn(harness);
			const doc = self.follow(harness, async ({ durable }: OpenHarness, observer, ctx) => {
				const observe = () => durable.observeDoc(Schedules, ROOT_CONVERSATION_ID, observer, ctx);
				const observed = await observe();
				if (observed !== undefined) return observed;
				// Not made before the first schedule; an observer needs one to follow.
				await durable.commit(async (tx) => {
					await tx.doc(Schedules, ROOT_CONVERSATION_ID);
				}, ctx);
				return (await observe())!;
			});
			return {
				schedules: () => self.derive([doc], ([{ schedules }]) => schedules.map(shown)),
				cancel: async ({ id }, ctx) => {
					const { durable } = (await until(harness, (open) => open !== undefined, ctx))!;
					// One that is gone already is as the person wants it.
					await durable.commit(async (tx) => {
						await removeSchedule(tx, ROOT_CONVERSATION_ID, id);
					}, ctx);
					return null;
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
