// A session's schedules in its area, for people: what comes when, and Cancel.
import { Button, Text } from "@earendil-works/elanor-react";
import { ErrorLine, plugin, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { SessionSchedules } from "./contract.ts";
import { messages } from "./messages.ts";
import { schedulePlugin } from "./plugin.ts";
import styles from "./schedules.module.css";

export const SchedulesPane = plugin(schedulePlugin.name).sidePart<undefined>("list");

const READ = ["schedules"] as const;

export function SchedulesView({ session }: Pick<SidePartProps<undefined>, "session">) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionSchedules, { session }, READ);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind === "loading") return null;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "unavailable") return <Text>{t("noAccess")}</Text>;
	const { schedules } = hold.held.data;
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
									{t("next", row.nextAt)} · {t("repeats", row.every ?? null, row.cron ?? null, row.tz ?? "")}
									{row.fires === 0 && row.maxIterations === undefined
										? ""
										: ` · ${t("fired", row.fires, row.maxIterations ?? null)}`}
								</span>
							</div>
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
