/**
 * test-e2e.ts
 *
 * Automated in-game smoke test runner:
 * 1. Ensures gta3.exe is not already running.
 * 2. Builds with --test-harness and installs into GTA3.
 * 3. Launches gta3.exe, waits for TestHarness to finish (or times out),
 *    and verifies both game logs (`diagnoseExit`) and `test_harness.log`.
 */

import { join } from "@std/path";
import { diagnoseExit } from "./game-exit.ts";
import { say } from "./log.ts";

const gta3Base = Deno.env.get("GTA3");
if (!gta3Base) {
  say.error("GTA3 environment variable is not set in .env");
  Deno.exit(1);
}

// Check if gta3.exe is already running before installing
const tasklistExe = join(
  Deno.env.get("SystemRoot") || "C:\\Windows",
  "System32",
  "tasklist.exe",
);
const psCheck = await new Deno.Command(tasklistExe, {
  args: ["/FI", "IMAGENAME eq gta3.exe", "/NH"],
}).output();
if (new TextDecoder().decode(psCheck.stdout).toLowerCase().includes("gta3.exe")) {
  say.error("gta3.exe is currently running. Close it before running test:e2e.");
  Deno.exit(1);
}

say.heading("Building Eventide III with --test-harness...");
const build = await new Deno.Command("deno", {
  args: [
    "run",
    "--env-file=.env",
    "--allow-env",
    "--allow-read",
    "--allow-write",
    "--allow-run",
    "scripts/build.ts",
    "--test-harness",
  ],
  stdout: "inherit",
  stderr: "inherit",
}).output();
if (!build.success) Deno.exit(1);

say.heading("Installing into GTA III...");
const install = await new Deno.Command("deno", {
  args: [
    "run",
    "--env-file=.env",
    "--allow-env",
    "--allow-read",
    "--allow-write",
    "--allow-run",
    "scripts/install.ts",
  ],
  stdout: "inherit",
  stderr: "inherit",
}).output();
if (!install.success) Deno.exit(1);

const exePath = join(gta3Base, "gta3.exe");
const launchedAt = Date.now();
say.heading(`Launching ${exePath} for automated smoke test...`);
const child = new Deno.Command(exePath, { cwd: gta3Base }).spawn();

const HARD_TIMEOUT_MS = 120_000;
let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  try {
    child.kill("SIGKILL");
  } catch {
    // Ignore
  }
}, HARD_TIMEOUT_MS);

await child.status;
clearTimeout(timer);

async function freshLog(...path: string[]): Promise<string> {
  const file = join(gta3Base!, ...path);
  try {
    const modified = (await Deno.stat(file)).mtime?.getTime() ?? 0;
    return modified >= launchedAt ? await Deno.readTextFile(file) : "";
  } catch {
    return "";
  }
}

const diagnosis = diagnoseExit({
  cleo: await freshLog("cleo.log"),
  scrlog: await freshLog("scrlog.log"),
  modloader: await freshLog("modloader", "modloader.log"),
});

let harnessLog = await freshLog("modloader", "Eventide", "test_harness.log");
if (!harnessLog) harnessLog = await freshLog("test_harness.log");

if (timedOut) {
  say.error(`E2E smoke test timed out after ${HARD_TIMEOUT_MS / 1000}s`);
  Deno.exit(1);
}
if (diagnosis.exception || (diagnosis.crashed && !harnessLog.includes("RESULT: PASS"))) {
  say.error(`Game crashed during E2E test: ${diagnosis.signs.join("; ")}`);
  if (diagnosis.exception) say.fail(`  ${diagnosis.exception}`);
  Deno.exit(1);
}
if (!harnessLog.includes("RESULT: PASS")) {
  say.error("TestHarness did not report RESULT: PASS:");
  console.error(harnessLog || "(test_harness.log missing or stale)");
  Deno.exit(1);
}

say.pass("In-game E2E smoke test PASSED:");
for (const line of harnessLog.trim().split(/\r?\n/)) {
  say.text(`  ${line}`);
}
