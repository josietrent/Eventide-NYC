/**
 * run-cpp-tests.ts
 *
 * Compiles and runs `plugins/tests/host_tests.cpp` as a standalone host .exe
 * using the installed MSVC toolchain (no gta3.exe required).
 */

import { ensureDir } from "@std/fs/ensure-dir";
import { join } from "@std/path";
import { say } from "./log.ts";

async function findMsvcX86Toolchain(): Promise<{
  clExe: string;
  includes: string[];
  libs: string[];
} | null> {
  const vswhere = join(
    Deno.env.get("ProgramFiles(x86)") || "C:\\Program Files (x86)",
    "Microsoft Visual Studio",
    "Installer",
    "vswhere.exe",
  );
  let vsPath = "";
  try {
    const out = await new Deno.Command(vswhere, {
      args: [
        "-latest",
        "-products",
        "*",
        "-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
        "-property",
        "installationPath",
      ],
    }).output();
    if (out.success) {
      vsPath = new TextDecoder().decode(out.stdout).trim();
    }
  } catch {
    return null;
  }
  if (!vsPath) return null;

  const msvcBase = join(vsPath, "VC", "Tools", "MSVC");
  const msvcVersions: string[] = [];
  for await (const entry of Deno.readDir(msvcBase)) {
    if (entry.isDirectory) msvcVersions.push(entry.name);
  }
  msvcVersions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

  let msvcDir = "";
  let clExe = "";
  for (const ver of msvcVersions) {
    const root = join(msvcBase, ver);
    const candidate = join(root, "bin", "Hostx64", "x86", "cl.exe");
    try {
      if (Deno.statSync(candidate).isFile) {
        msvcDir = root;
        clExe = candidate;
        break;
      }
    } catch {
      // Try next
    }
  }
  if (!clExe) return null;

  const sdkRoots: string[] = [];
  const envSdk = Deno.env.get("WindowsSdkDir");
  if (envSdk) sdkRoots.push(envSdk);
  sdkRoots.push(
    join(
      Deno.env.get("ProgramFiles(x86)") || "C:\\Program Files (x86)",
      "Windows Kits",
      "10",
    ),
  );
  const vsDriveMatch = vsPath.match(/^[A-Za-z]:/);
  if (vsDriveMatch) {
    sdkRoots.push(join(`${vsDriveMatch[0]}\\`, "Windows Kits", "10"));
  }
  sdkRoots.push("D:\\Windows Kits\\10");

  for (const sdkRoot of sdkRoots) {
    const sdkIncRoot = join(sdkRoot, "Include");
    const sdkLibRoot = join(sdkRoot, "Lib");
    const sdkVers: string[] = [];
    try {
      for await (const entry of Deno.readDir(sdkIncRoot)) {
        if (entry.isDirectory && entry.name.startsWith("10.")) {
          sdkVers.push(entry.name);
        }
      }
    } catch {
      continue;
    }
    sdkVers.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const sdkVer of sdkVers) {
      try {
        if (Deno.statSync(join(sdkIncRoot, sdkVer, "um", "windows.h")).isFile) {
          return {
            clExe,
            includes: [
              join(msvcDir, "include"),
              join(sdkIncRoot, sdkVer, "ucrt"),
              join(sdkIncRoot, sdkVer, "shared"),
              join(sdkIncRoot, sdkVer, "um"),
            ],
            libs: [
              join(msvcDir, "lib", "x86"),
              join(sdkLibRoot, sdkVer, "ucrt", "x86"),
              join(sdkLibRoot, sdkVer, "um", "x86"),
            ],
          };
        }
      } catch {
        // Try next version
      }
    }
  }
  return null;
}

if (import.meta.main) {
  const cwd = Deno.cwd();
  const toolchain = await findMsvcX86Toolchain();
  if (!toolchain) {
    say.error("MSVC x86 toolchain not found; cannot run C++ host tests.");
    Deno.exit(1);
  }

  const cacheDir = join(cwd, ".cache", "cpp-tests");
  await ensureDir(cacheDir);
  const src = join(cwd, "plugins", "tests", "host_tests.cpp");
  const exe = join(cacheDir, "host_tests.exe");

  const args = [
    "/nologo",
    "/std:c++17",
    "/EHsc",
    "/O2",
    "/W4",
    ...toolchain.includes.map((d) => `/I${d}`),
    src,
    `/Fo${join(cacheDir, "host_tests.obj")}`,
    `/Fe${exe}`,
    "/link",
    ...toolchain.libs.map((d) => `/LIBPATH:${d}`),
  ];

  const compile = await new Deno.Command(toolchain.clExe, { args }).output();
  if (!compile.success) {
    say.error("Failed to compile C++ host tests:");
    console.error(new TextDecoder().decode(compile.stdout));
    console.error(new TextDecoder().decode(compile.stderr));
    Deno.exit(1);
  }

  const run = await new Deno.Command(exe).output();
  if (!run.success) {
    say.error("C++ host tests failed:");
    console.error(new TextDecoder().decode(run.stdout));
    console.error(new TextDecoder().decode(run.stderr));
    Deno.exit(1);
  }
  say.pass(new TextDecoder().decode(run.stdout).trim());
}
