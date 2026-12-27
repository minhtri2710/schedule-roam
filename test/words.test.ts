// The words for a repeat, read back and held against the times it really comes: a wrong sentence is worse than the code.
import assert from "node:assert/strict";
import { it } from "node:test";
import { nextCronAt, parseCron } from "../src/cron.ts";
import { cronWords } from "../src/words.ts";

const DAY = 86_400_000;
const EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const VI = ["Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"];

it("says the usual repeats in words", () => {
	for (const [cron, en, vi] of [
		["30 7 * * *", "every day at 07:30", "mỗi ngày lúc 07:30"],
		["0 9 * * 1-5", "Monday to Friday at 09:00", "thứ Hai đến thứ Sáu lúc 09:00"],
		["0 18 * * 1,3,5", "every Monday, Wednesday and Friday at 18:00", "mỗi thứ Hai, thứ Tư và thứ Sáu lúc 18:00"],
		["0 10 * * 0,6", "every Saturday and Sunday at 10:00", "mỗi thứ Bảy và Chủ nhật lúc 10:00"],
		["0 10 * * 7", "every Sunday at 10:00", "mỗi Chủ nhật lúc 10:00"],
		["0 9,17 * * *", "every day at 09:00 and 17:00", "mỗi ngày lúc 09:00 và 17:00"],
		["5 0 1 * *", "on day 1 of every month at 00:05", "ngày 1 mỗi tháng lúc 00:05"],
	] as const)
		assert.deepEqual([cronWords(cron, "en"), cronWords(cron, "vi")], [en, vi], cron);
});

it("leaves the rest to the code", () => {
	for (const cron of [
		"0 0 13 * 5", // the 13th, and every Friday
		"0 9 */2 * 1", // odd days, and every Monday
		"0 9 */1 * 1", // every day, however it looks
		"0 9 1-31 * 1",
		"0 9 1 * 0-6",
		"0 9 31 * *", // not in every month
		"0 9 1,15 * *",
		"0 9 1 1 *",
		"0 9 * 1-6 1",
		"*/15 * * * *",
		"0 * * * *",
		"0 9-17 * * 1-5",
	])
		for (const language of ["en", "vi"] as const) assert.equal(cronWords(cron, language), undefined, cron);
});

/** What a sentence promises, read as a person reads it: whether a date counts, and the minutes of the day. */
function read(sentence: string, language: "en" | "vi") {
	const [days, times] = sentence.split(language === "en" ? " at " : " lúc ") as [string, string];
	const names = language === "en" ? EN : VI;
	const month = (language === "en" ? /^on day (\d+) of every month$/ : /^ngày (\d+) mỗi tháng$/).exec(days);
	const range = language === "en" ? " to " : " đến ";
	const counts = (date: Date) => {
		if (month) return date.getUTCDate() === Number(month[1]);
		if (days === (language === "en" ? "every day" : "mỗi ngày")) return true;
		if (days.includes(range)) {
			const [from, to] = days.split(range).map((name) => names.indexOf(name)) as [number, number];
			assert.ok(from >= 0 && to >= 0, days);
			return date.getUTCDay() >= from && date.getUTCDay() <= to;
		}
		const listed = days.replace(/^(every|mỗi) /, "").split(/, | and | và /);
		assert.ok(listed.length > 0 && listed.every((name) => names.includes(name)), days);
		return listed.includes(names[date.getUTCDay()]!);
	};
	const minutes = times.split(/, | and | và /).map((time) => {
		assert.match(time, /^\d\d:\d\d$/);
		return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
	});
	return { counts, minutes };
}

it("promises exactly the times that come, for every sentence it makes", () => {
	const minute = ["0", "5", "30", "0,30", "59", "*/30", "*"];
	const hour = ["0", "9", "23", "9,17", "8-10", "*/12", "22-23", "*"];
	const day = ["*", "1", "28", "29", "31", "1,15", "*/2", "*/31", "1-31", "*/1", "5-5"];
	const month = ["*", "1", "1-12", "*/2", "*/1"];
	const weekday = [
		"*",
		"0",
		"7",
		"1-5",
		"0,6",
		"6-7",
		"5,7",
		"0-6",
		"0-7",
		"1-7",
		"*/2",
		"*/1",
		"2-4",
		"1,2,3,4,5",
		"0-5",
	];
	const from = Date.parse("2027-12-30T12:34:00Z"); // over a leap day
	let said = 0;
	for (const m of minute)
		for (const h of hour)
			for (const d of day)
				for (const mo of month)
					for (const w of weekday) {
						const cron = [m, h, d, mo, w].join(" ");
						const [en, vi] = [cronWords(cron, "en"), cronWords(cron, "vi")];
						assert.equal(en === undefined, vi === undefined, cron);
						if (en === undefined || vi === undefined) continue;
						said++;
						const parsed = parseCron(cron, "UTC");
						const real: number[] = [];
						for (let at = from; real.length < 40; real.push(at)) at = nextCronAt(parsed, at)!;
						const last = real.at(-1)!;
						for (const [sentence, language] of [
							[en, "en"],
							[vi, "vi"],
						] as const) {
							const { counts, minutes } = read(sentence, language);
							const promised: number[] = [];
							for (let date = Math.floor(from / DAY) * DAY; date <= last; date += DAY)
								if (counts(new Date(date))) promised.push(...minutes.map((each) => date + each * 60_000));
							assert.deepEqual(
								promised.filter((at) => at > from && at <= last).sort((a, b) => a - b),
								real,
								`${cron}: ${sentence}`,
							);
						}
					}
	assert.ok(said > 500, `${said} sentences`);
});
