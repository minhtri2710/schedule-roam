// A session's schedules in its area, for people: what comes when, a switch for what repeats, and Cancel.
import { Button, Switch, Text } from "@earendil-works/elanor-react";
import { ErrorLine, plugin, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef } from "react";
import { SessionSchedules } from "./contract.ts";
import { messages } from "./messages.ts";
import { schedulePlugin } from "./plugin.ts";
import styles from "./schedules.module.css";

export const SchedulesPane = plugin(schedulePlugin.name).sidePart<undefined>("list");

const READ = ["schedules", "off"] as const;
/** A second press this soon is a double click's: it would turn the switch back. */
const CALM_MS = 800;

export function SchedulesView({ session }: Pick<SidePartProps<undefined>, "session">) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionSchedules, { session }, READ);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind === "loading") return null;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "unavailable") return <Text>{t("noAccess")}</Text>;
	const { schedules, off } = hold.held.data;
	const { stop } = hold.held.can;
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
							</div>
							{stop === undefined || (row.every === undefined && row.cron === undefined) ? null : (
								<RunSwitch
									label={t("run", row.prompt.slice(0, 80))}
									on={!off.includes(row.id)}
									onChange={(on) => void action.overlap((ctx) => stop.setOff({ id: row.id, off: !on }, ctx))}
								/>
							)}
							{stop === undefined ? null : (
								<Button
									aria-label={t("cancelOne", row.prompt.slice(0, 80))}
									disabled={action.pending}
									focusableWhenDisabled
									hierarchy="secondary"
									onClick={() => void action.run((ctx) => stop.cancel({ id: row.id }, ctx))}
								>
									{t("cancel")}
								</Button>
							)}
						</li>
					))}
			</ul>
		</div>
	);
}

function RunSwitch({
	label,
	on,
	onChange,
}: {
	readonly label: string;
	readonly on: boolean;
	readonly onChange: (on: boolean) => void;
}) {
	const pressed = useRef(Number.NEGATIVE_INFINITY);
	return (
		<Switch.Root
			aria-label={label}
			checked={on}
			onCheckedChange={(next) => {
				const now = performance.now();
				if (now - pressed.current < CALM_MS) return;
				pressed.current = now;
				onChange(next);
			}}
		>
			<Switch.Thumb />
		</Switch.Root>
	);
}
