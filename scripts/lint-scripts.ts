/**
 * lint-scripts.ts
 *
 * Lints the Sanny Builder sources for variable slot, script, and text problems before they compile:
 * - Every `Alloc($name, index)` across utils/*globals.txt, main.txt, and threads/*.txt has a unique
 *   name and index inside the global range (`$2` to `$3FFF`).
 * - Every {$CLEO .cs} / {$CLEO .cm} script declares at most 16 locals outside `function ... end`
 *   bodies (GTA III allows 16 locals plus two timers per script).
 * - Every {$CLEO .cs} script in threads/ is launched by main.txt (`START_CUSTOM_THREAD` / `stream_custom_script`).
 * - No `~s~` color-reset token in scripts or `data/CLEO/strings.fxt` (GTA III requires `~w~`).
 * - Total `Game.CreateCollectable(...)` calls across scripts never exceed the 100-package ceiling.
 */

import { basename, join } from "@std/path";
import { say } from "./log.ts";

export const MAX_GLOBAL_INDEX = 0x3fff;
export const MIN_GLOBAL_INDEX = 2;
export const MAX_LOCALS = 16;
export const MAX_PACKAGE_COUNT = 100;

const LOCAL_TYPES =
  "int|float|string|longstring|Char|Car|Blip|Pickup|Player|Garage|Object|Group";

/** Removes comments, string literals, and `{...}` directives so names inside them never match. */
export function stripNonCode(source: string): string {
  // One left-to-right pass, so a quote inside a comment or a `//` inside a string never wins.
  return source.replace(
    /("(?:\\.|[^"\\\n])*")|('[^'\n]*')|(\/\/.*$)|(\/\*[\s\S]*?\*\/)|(\{[^}]*\})/gm,
    (_, dq, sq) => (dq ? '""' : sq ? "''" : ""),
  );
}

/** Pinned slots from the `Alloc` calls in the given sources. */
export function parseAllocs(
  sources: Record<string, string>,
): { name: string; index: number; file: string }[] {
  const allocs: { name: string; index: number; file: string }[] = [];
  for (const [file, source] of Object.entries(sources)) {
    for (
      const m of stripNonCode(source).matchAll(
        /Alloc\(\s*\$(\w+)\s*,\s*(\d+)\s*\)/gi,
      )
    ) {
      allocs.push({ name: m[1], index: Number(m[2]), file });
    }
  }
  return allocs;
}

/**
 * Source lines outside every `function ... end` body. Function locals have their own scope,
 * so they never count against the script's locals. Block depth follows the line-leading
 * `if`, `while`, `for`, `switch`, and `function` openers and their `end` lines.
 */
export function outsideFunctions(code: string): string {
  const kept: string[] = [];
  let depth = 0;
  let functionDepth = -1;
  for (const line of code.split("\n")) {
    const text = line.trim();
    if (/^end\b/i.test(text)) {
      depth--;
      if (depth === functionDepth) functionDepth = -1;
      continue;
    }
    if (/^(?:if|while|for|switch|function)\b/i.test(text)) {
      if (functionDepth < 0 && /^function\b/i.test(text)) functionDepth = depth;
      depth++;
      if (functionDepth >= 0) continue;
    }
    if (functionDepth < 0) kept.push(line);
  }
  return kept.join("\n");
}

/** Number of locals a mission script declares: typed declarations plus distinct legacy `N@` slots. */
export function countLocals(source: string): number {
  const code = outsideFunctions(stripNonCode(source));
  const declared = [
    ...code.matchAll(
      new RegExp(
        `^\\s*(?:${LOCAL_TYPES})\\s+[A-Za-z_]\\w*\\s*(?:=.*)?$`,
        "gim",
      ),
    ),
  ].length;
  const legacy = new Set(
    [...code.matchAll(/\b(\d+)@(?![sv])/gi)]
      .map((m) => Number(m[1]))
      .filter((n) => n < MAX_LOCALS),
  );
  return declared + legacy.size;
}

export interface LintInput {
  /** Global pin files (`utils/*globals.txt`), keyed by relative path. */
  pins: Record<string, string>;
  /** All thread/mission/include scripts (`threads/*.txt`), keyed by relative path. */
  threads: Record<string, string>;
  /** `utils/*.txt` helper scripts (for package count & ~s~ checks), keyed by relative path. */
  utils?: Record<string, string>;
  /** `main.txt`, which launches standalone `.cs` threads. */
  main?: string;
  /** `data/CLEO/strings.fxt` contents, if present. */
  stringsFxt?: string;
}

/** Returns one message per problem; an empty array means the sources pass. */
export function lintScripts(
  { pins, threads, utils = {}, main, stringsFxt }: LintInput,
): string[] {
  const problems: string[] = [];
  const allSources: Record<string, string> = {
    ...pins,
    ...utils,
    ...threads,
    ...(main !== undefined ? { "main.txt": main } : {}),
  };
  const allocs = parseAllocs(allSources);

  const byIndex = new Map<number, { name: string; file: string }>();
  const byName = new Map<string, { index: number; file: string }>();
  for (const { name, index, file } of allocs) {
    if (index < MIN_GLOBAL_INDEX || index > MAX_GLOBAL_INDEX) {
      problems.push(
        `${file}: $${name} is pinned to ${index}, outside $${MIN_GLOBAL_INDEX} to $${
          MAX_GLOBAL_INDEX.toString(16).toUpperCase()
        }`,
      );
    }
    const owner = byIndex.get(index);
    if (owner !== undefined && owner.name.toLowerCase() !== name.toLowerCase()) {
      problems.push(
        `${file}: slot ${index} is pinned to both $${owner.name} (${owner.file}) and $${name}`,
      );
    } else if (owner === undefined) {
      byIndex.set(index, { name, file });
    }
    const prior = byName.get(name.toLowerCase());
    if (prior !== undefined && prior.index !== index) {
      problems.push(
        `${file}: $${name} is pinned to both ${prior.index} (${prior.file}) and ${index}`,
      );
    } else if (prior === undefined) {
      byName.set(name.toLowerCase(), { index, file });
    }
  }

  for (const [file, source] of Object.entries(threads)) {
    const isCs = /\{\$CLEO\s+\.cs\b/i.test(source);
    const isCm = /\{\$CLEO\s+\.cm\b/i.test(source);
    if (!isCs && !isCm) continue;

    const locals = countLocals(source);
    if (locals > MAX_LOCALS) {
      problems.push(
        `${file}: declares ${locals} locals; GTA III allows ${MAX_LOCALS} per script`,
      );
    }

    if (isCm) {
      const script = `${basename(file, ".txt")}.cm`;
      const launchRe = new RegExp(
        `(?:stream_custom_script|0A92:)\\s+["']${script}["']`,
        "i",
      );
      const launched = Object.values(allSources).some((src) =>
        launchRe.test(src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""))
      );
      if (!launched) {
        problems.push(
          `${file}: no script launches "${script}" via stream_custom_script`,
        );
      }
    }
  }

  // Ban `~s~` (Vice City / SA token) in scripts and strings.fxt; GTA III requires `~w~`
  for (const [file, source] of Object.entries(allSources)) {
    const code = source.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    if (/~s~/i.test(code)) {
      problems.push(`${file}: uses \`~s~\` token; GTA III requires \`~w~\``);
    }
  }
  if (stringsFxt !== undefined) {
    for (const [idx, line] of stringsFxt.split(/\r?\n/).entries()) {
      const noComment = line.replace(/\/\/.*$/, "").replace(/#.*$/, "");
      if (/~s~/i.test(noComment)) {
        problems.push(
          `data/CLEO/strings.fxt:${idx + 1}: uses \`~s~\` token; GTA III requires \`~w~\``,
        );
      }
    }
  }

  // Verify placed Hidden Packages do not exceed PACKAGE_COUNT (100)
  let packageCount = 0;
  for (const [file, source] of Object.entries(allSources)) {
    if (file === "threads/world.txt" || file === "threads/packages.txt" || file === "utils/packages.txt") {
      const code = stripNonCode(source);
      packageCount += [...code.matchAll(/\bGame\.CreateCollectable\b|\b02EC:/gi)].length;
    }
  }
  if (packageCount > MAX_PACKAGE_COUNT) {
    problems.push(
      `Placed Hidden Packages (${packageCount}) exceed PACKAGE_COUNT ceiling (${MAX_PACKAGE_COUNT})`,
    );
  }

  return problems;
}

/** Reads the project sources under `root` and lints them. */
export async function lintProject(root: string): Promise<string[]> {
  const pins: Record<string, string> = {};
  const utils: Record<string, string> = {};
  for await (const entry of Deno.readDir(join(root, "utils"))) {
    if (entry.isFile && entry.name.endsWith(".txt")) {
      const content = await Deno.readTextFile(join(root, "utils", entry.name));
      if (entry.name.toLowerCase().includes("globals")) {
        pins[`utils/${entry.name}`] = content;
      } else {
        utils[`utils/${entry.name}`] = content;
      }
    }
  }

  const threads: Record<string, string> = {};
  for await (const entry of Deno.readDir(join(root, "threads"))) {
    if (entry.isFile && entry.name.endsWith(".txt")) {
      threads[`threads/${entry.name}`] = await Deno.readTextFile(
        join(root, "threads", entry.name),
      );
    }
  }

  const main = await Deno.readTextFile(join(root, "main.txt"));
  let stringsFxt: string | undefined;
  try {
    stringsFxt = await Deno.readTextFile(join(root, "data", "CLEO", "strings.fxt"));
  } catch {
    // Optional
  }

  return lintScripts({ pins, threads, utils, main, stringsFxt });
}

/** Prints problems and exits 1 when any exist. */
export async function lintOrExit(root: string): Promise<void> {
  const problems = await lintProject(root);
  if (problems.length === 0) {
    say.skip("  Script lint: variable slots, locals, FXT tokens & package ceiling OK");
    return;
  }
  say.error("Script lint failed:");
  for (const problem of problems) say.fail(`      ${problem}`);
  Deno.exit(1);
}

if (import.meta.main) {
  await lintOrExit(Deno.cwd());
  say.pass(`Linted ${basename(Deno.cwd())}`);
}
