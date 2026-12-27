import { parseCron } from "./cron.ts";

/** More times a day than this are read faster as code. */
const TIMES_MAX = 4;
/** Every month has the days up to this one. */
const DAY_MAX = 28;
/** Monday first. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

const list = (words: readonly string[], and: string) =>
	words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${and} ${words.at(-1)}`;

const LANGUAGES = {
	en: {
		names: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
		and: "and",
		daily: "every day",
		workdays: "Monday to Friday",
		on: (days: string) => `every ${days}`,
		monthly: (day: number) => `on day ${day} of every month`,
		at: (days: string, times: string) => `${days} at ${times}`,
	},
	vi: {
		names: ["Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"],
		and: "và",
		daily: "mỗi ngày",
		workdays: "thứ Hai đến thứ Sáu",
		on: (days: string) => `mỗi ${days}`,
		monthly: (day: number) => `ngày ${day} mỗi tháng`,
		at: (days: string, times: string) => `${days} lúc ${times}`,
	},
};

/** A usual repeat in words: some times a day, daily, on days of the week or on one day of each month. Else undefined. */
export function cronWords(fields: string, language: keyof typeof LANGUAGES): string | undefined {
	const { minutes, hours, days, months, weekdays, anyDay } = parseCron(fields, "UTC");
	if (months.size < 12 || anyDay || minutes.length * hours.length > TIMES_MAX) return undefined;
	const words = LANGUAGES[language];
	const [day = 0] = days;
	const week = WEEK.filter((each) => weekdays.has(each));
	let when: string;
	if (days.size === 31)
		when =
			week.length === 7
				? words.daily
				: week.join() === "1,2,3,4,5"
					? words.workdays
					: words.on(
							list(
								week.map((each) => words.names[each]!),
								words.and,
							),
						);
	else if (days.size === 1 && day <= DAY_MAX && week.length === 7) when = words.monthly(day);
	else return undefined;
	const two = (value: number) => String(value).padStart(2, "0");
	const times = hours.flatMap((hour) => minutes.map((minute) => `${two(hour)}:${two(minute)}`));
	return words.at(when, list(times, words.and));
}
