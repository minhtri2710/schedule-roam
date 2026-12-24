import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SCHEDULE_SWITCHES, ScheduleTools } from "./contract.ts";
import { schedulePlugin } from "./plugin.ts";

const Switches = schedulePlugin.thingValue(ScheduleTools, "switches", switchesValue(SCHEDULE_SWITCHES));

export default defineFacet((host) => serveToolSwitches(host, ScheduleTools, SCHEDULE_SWITCHES, Switches));
