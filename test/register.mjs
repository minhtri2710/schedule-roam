// Pi Roam's register for tests, which knows only where older versions of Playwright put a Mac's Chromium.
import { existsSync, globSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const APP = "Google Chrome for Testing";
const installed = ["Google Chrome", "Chromium"].some((name) => existsSync(`/Applications/${name}.app`));
if (process.platform === "darwin" && !process.env.CHROMIUM_BIN && !installed) {
	const kept = join(homedir(), "Library/Caches/ms-playwright");
	const revision = (path) => Number(/^chromium-(\d+)/.exec(path)?.[1]);
	const [newest] = globSync(`chromium-*/chrome-mac*/${APP}.app/Contents/MacOS/${APP}`, { cwd: kept }).sort(
		(a, b) => revision(b) - revision(a),
	);
	if (newest !== undefined) process.env.CHROMIUM_BIN = join(kept, newest);
}
await import("@earendil-works/pi-roam/v1/testing/register");
