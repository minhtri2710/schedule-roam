import { schedulePlugin } from "./plugin.ts";

export const messages = schedulePlugin.messages({
	en: {
		kindTitle: "Schedule",
		toolsNote:
			"Agents can send themselves a prompt later, once or repeatedly. Each delivery is a turn and uses the model.",
		toolsHidden: "Disabled here: agents here and below get no schedule tools. Schedules already set still run.",
		toolCreate: "Set reminders and repeating prompts",
		toolList: "List a session's schedules",
		toolCancel: "Cancel schedules",
	},
});
