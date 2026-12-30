import { formatTime } from "@earendil-works/pi-roam/v1";
import { schedulePlugin } from "./plugin.ts";
import { cronWords } from "./src/words.ts";

const WHEN: Intl.DateTimeFormatOptions = {
	...({ weekday: "short", day: "numeric", month: "short", year: "numeric" } as const),
	...({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const),
};
const MINUTE = 60_000;
const UNITS = [
	[1440 * MINUTE, "d", "ngày"],
	[60 * MINUTE, "h", "giờ"],
	[MINUTE, "min", "phút"],
] as const;

/** In the largest unit that fits whole, else in minutes. */
function duration(ms: number, language: "en" | "vi"): string {
	const [unit, en, vi] = UNITS.find(([each]) => ms % each === 0) ?? UNITS[2];
	return `${Number((ms / unit).toFixed(2))} ${language === "en" ? en : vi}`;
}

export const messages = schedulePlugin.messages({
	en: {
		kindTitle: "Schedule",
		toolsNote:
			"Agents can send themselves a prompt later, once or repeatedly. Each delivery is a turn and uses the model.",
		toolsHidden:
			"Disabled here: agents here and below get no schedule tools. Schedules already set still run: cancel them in their session, under + and Schedule.",
		none: "Nothing is scheduled in this session. Ask its agent to remind you, or itself, of something.",
		noAccess: "You may not see this session's schedules.",
		next: (at: number) => `Next ${formatTime(at, WHEN)}`,
		off: (at: number) => `Off, if turned on: ${formatTime(at, WHEN)}`,
		run: (prompt: string) => `Run: ${prompt}`,
		repeats: (every: number | null, cron: string | null, tz: string) =>
			cron !== null
				? `${cronWords(cron, "en") ?? `cron ${cron}`} (${tz})`
				: every !== null
					? `every ${duration(every, "en")}`
					: "once",
		fired: (fires: number, max: number | null) => (max === null ? `sent ${fires}×` : `sent ${fires} of ${max}`),
		cancel: "Cancel",
		cancelOne: (prompt: string) => `Cancel: ${prompt}`,
		runNow: "Run now",
		runNowOne: (prompt: string) => `Run now: ${prompt}`,
		sent: "Sent to the chat.",
		notSent: "Not sent again: it is waiting or running already.",
		toolCreate: "Set reminders and repeating prompts",
		toolList: "List a session's schedules",
		toolCancel: "Cancel schedules",
	},
});

/** The list's texts; what Settings says stays English. */
const vi = {
	none: "Phiên này chưa có lịch nào. Hãy nhờ tác tử của phiên nhắc bạn, hoặc tự nhắc nó, về một việc.",
	noAccess: "Bạn không được xem lịch của phiên này.",
	next: (at: number) => `Lần tới ${formatTime(at, WHEN)}`,
	off: (at: number) => `Đang tắt, nếu bật lại: ${formatTime(at, WHEN)}`,
	run: (prompt: string) => `Chạy: ${prompt}`,
	repeats: (every: number | null, cron: string | null, tz: string) =>
		cron !== null
			? `${cronWords(cron, "vi") ?? `cron ${cron}`} (${tz})`
			: every !== null
				? `mỗi ${duration(every, "vi")}`
				: "một lần",
	fired: (fires: number, max: number | null) => (max === null ? `đã gửi ${fires} lần` : `đã gửi ${fires}/${max} lần`),
	cancel: "Hủy",
	cancelOne: (prompt: string) => `Hủy: ${prompt}`,
	runNow: "Chạy ngay",
	runNowOne: (prompt: string) => `Chạy ngay: ${prompt}`,
	sent: "Đã gửi vào cuộc trò chuyện.",
	notSent: "Không gửi thêm: lịch này đang chờ hoặc đang chạy.",
};
export const vietnamese = { namespace: messages.namespace, locale: "vi", messages: vi };
