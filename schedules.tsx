// A session's schedules in its area, for people: what comes when, a switch for what repeats, Cancel and Run now.
import { Button, Switch, Text } from "@earendil-works/elanor-react";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { ErrorLine, plugin, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef, useState } from "react";
import { SessionSchedules } from "./contract.ts";
import { messages } from "./messages.ts";
import { schedulePlugin } from "./plugin.ts";
import styles from "./schedules.module.css";

export const SchedulesPane = plugin(schedulePlugin.name).sidePart<undefined>("list");

const READ = ["schedules", "off"] as const;
/** A press this soon after another is a double click's: it would turn a switch back, or hit a row that moved there. */
const CALM_MS = 800;

export function SchedulesView({ session }: Pick<SidePartProps<undefined>, "session">) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionSchedules, { session }, READ);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const [ran, setRan] = useState<{ id: string; sent: boolean }>();
	const pressedAt = useRef(Number.NEGATIVE_INFINITY);
	/** The press of each schedule that got no answer: it may have arrived, so the next one is the same press again. */
	const unanswered = useRef(new Map<string, string>());
	const press = (act: () => void) => {
		const now = performance.now();
		if (now - pressedAt.current < CALM_MS) return;
		pressedAt.current = now;
		act();
	};
	if (hold.kind === "loading") return null;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "unavailable") return <Text>{t("noAccess")}</Text>;
	const { schedules, off } = hold.held.data;
	const { stop } = hold.held.can;
	const run = async (id: string, { runNow }: NonNullable<typeof stop>) => {
		setRan(undefined);
		// Named here, so that the call sends once however often it arrives.
		const request = { id, press: unanswered.current.get(id) ?? uuidv7() };
		unanswered.current.set(id, request.press);
		const answer = await action.run((ctx) => runNow(request, ctx));
		if (answer.kind !== "done") return;
		unanswered.current.delete(id);
		setRan({ id, sent: answer.value.sent });
	};
	return (
		<div className={styles.pane} data-schedules="">
			<ErrorLine text={action.error} />
			{schedules.length === 0 ? <Text>{t("none")}</Text> : null}
			<ul className={styles.list}>
				{schedules
					.toSorted((a, b) => a.nextAt - b.nextAt)
					.map((row) => (
						<li className={styles.row} data-schedule={row.id} key={row.id}>
							<div className={styles.words}>
								<span className={styles.prompt}>{row.prompt}</span>
								<span className={styles.when}>
									{t(off.includes(row.id) ? "off" : "next", row.nextAt)} ·{" "}
									{t("repeats", row.every ?? null, row.cron ?? null, row.tz ?? "")}
									{row.fires === 0 && row.maxIterations === undefined
										? ""
										: ` · ${t("fired", row.fires, row.maxIterations ?? null)}`}
								</span>
								<output className={styles.when}>
									{ran?.id === row.id ? t(ran.sent ? "sent" : "notSent") : null}
								</output>
							</div>
							{stop === undefined || (row.every === undefined && row.cron === undefined) ? null : (
								<Switch.Root
									aria-label={t("run", row.prompt.slice(0, 80))}
									checked={!off.includes(row.id)}
									onCheckedChange={(on) =>
										press(() => void action.overlap((ctx) => stop.setOff({ id: row.id, off: !on }, ctx)))
									}
								>
									<Switch.Thumb />
								</Switch.Root>
							)}
							{stop === undefined ? null : (
								<div className={styles.buttons}>
									<Button
										aria-label={t("cancelOne", row.prompt.slice(0, 80))}
										disabled={action.pending}
										focusableWhenDisabled
										hierarchy="secondary"
										onClick={() => press(() => void action.run((ctx) => stop.cancel({ id: row.id }, ctx)))}
									>
										{t("cancel")}
									</Button>
									<Button
										aria-label={t("runNowOne", row.prompt.slice(0, 80))}
										disabled={action.pending}
										focusableWhenDisabled
										hierarchy="secondary"
										// A held Enter clicks again and again.
										onKeyDown={(event) => {
											if (event.key === "Enter" && event.repeat) event.preventDefault();
										}}
										onClick={() => press(() => void run(row.id, stop))}
									>
										{t("runNow")}
									</Button>
								</div>
							)}
						</li>
					))}
			</ul>
		</div>
	);
}
