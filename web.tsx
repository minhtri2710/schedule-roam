import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, HistoryIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { SCHEDULE_SWITCHES, ScheduleTools } from "./contract.ts";
import { messages, vietnamese } from "./messages.ts";
import { SchedulesPane, SchedulesView } from "./schedules.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, [...messages.translations, vietnamese]);
	self.contribute(SessionParts, [
		sidePart({
			token: SchedulesPane,
			title: messages.message("kindTitle"),
			icon: HistoryIcon,
			component: SchedulesView,
		}),
	]);
	switchesPage(self, ScheduleTools, {
		makeRow: CheckRow,
		title: messages.message("kindTitle"),
		icon: HistoryIcon,
		switches: SCHEDULE_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			create: { label: messages.message("toolCreate") },
			list: { label: messages.message("toolList") },
			cancel: { label: messages.message("toolCancel") },
		},
	});
});
