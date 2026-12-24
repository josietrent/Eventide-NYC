/**
 * build-package-cutscene-audio.ts
 *
 * Builds the Act 3 finale cutscene audio edit (`the_package_act3.mp3`) and
 * cue manifest (`the_package_cues.json`) from `The Package.mp3`.
 *
 * Working WAV cache lives on D:\EventideRadioCache\the_package_act3.
 * Mastered with -3.0 dB peak headroom and a 1:1 dynamic ratio (no compression).
 */

import { join } from "@std/path";
import { ensureDir } from "@std/fs/ensure-dir";

export interface CutsceneCueMap {
  phase1StartMs: number;
  drumsCueMs: number;
  firstLyricMergeMs: number;
  phase2StartMs: number;
  feedMonsterFrostiesMs: number;
  phase3StartMs: number;
  phase4StartMs: number;
  loopOutroStartMs: number;
  creditsStartMs: number;
  totalMs: number;
}

export interface EditSegmentSpec {
  phase1And2Ms?: number;
  mainEditMs: number;
  outroLoopMs: number;
  creditsTailMs: number;
}

/**
 * Computes deterministic millisecond cue offsets for the Act 3 cutscene
 * and credits roll from segment durations.
 */
export function buildCutsceneCueMap(segments: EditSegmentSpec): CutsceneCueMap {
  const phase1And2Ms = segments.phase1And2Ms ?? 150_250;
  const phase3Ms = Math.max(0, segments.mainEditMs - phase1And2Ms - 30_000);
  const phase4StartMs = phase1And2Ms + phase3Ms;
  const creditsStartMs = phase4StartMs + segments.outroLoopMs;
  return {
    phase1StartMs: 0,
    drumsCueMs: 32_000,
    firstLyricMergeMs: 45_000,
    phase2StartMs: 70_000,
    feedMonsterFrostiesMs: 117_000,
    phase3StartMs: phase1And2Ms,
    phase4StartMs,
    loopOutroStartMs: phase4StartMs,
    creditsStartMs,
    totalMs: creditsStartMs + segments.creditsTailMs,
  };
}

function readEnvKey(repoDir: string, key: string): string | null {
  const fromEnv = Deno.env.get(key);
  if (fromEnv) return fromEnv.trim().replace(/^["']|["']$/g, "");
  try {
    const envText = Deno.readTextFileSync(join(repoDir, ".env"));
    const m = envText.match(new RegExp(`^${key}=(.+)$`, "m"));
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch {
    // Ignore missing .env
  }
  return null;
}

async function runFfmpeg(ffmpegBin: string, args: string[]): Promise<void> {
  const cmd = new Deno.Command(ffmpegBin, {
    args,
    stdout: "piped",
    stderr: "piped",
  });
  const out = await cmd.output();
  if (!out.success) {
    const err = new TextDecoder().decode(out.stderr);
    throw new Error(`ffmpeg failed (${args.join(" ")}):\n${err}`);
  }
}

async function probePeakDb(ffmpegBin: string, wavPath: string): Promise<number> {
  const cmd = new Deno.Command(ffmpegBin, {
    args: ["-i", wavPath, "-af", "volumedetect", "-f", "null", "-"],
    stdout: "piped",
    stderr: "piped",
  });
  const out = await cmd.output();
  const stderr = new TextDecoder().decode(out.stderr);
  const m = stderr.match(/max_volume:\s*([-\d.]+)\s*dB/);
  return m ? parseFloat(m[1]) : 0;
}

async function probeDurationMs(ffmpegBin: string, filePath: string): Promise<number> {
  const cmd = new Deno.Command(ffmpegBin, {
    args: ["-i", filePath, "-f", "null", "-"],
    stdout: "piped",
    stderr: "piped",
  });
  const out = await cmd.output();
  const stderr = new TextDecoder().decode(out.stderr);
  const m = stderr.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  if (!m) return 0;
  const hrs = parseInt(m[1], 10);
  const mins = parseInt(m[2], 10);
  const secs = parseFloat(m[3]);
  return Math.round((hrs * 3600 + mins * 60 + secs) * 1000);
}

/**
 * Builds `the_package_act3.mp3` and `the_package_cues.json` on D:\EventideRadioCache
 * and copies the final MP3 to `dist/audio/EC/` and `$GTA3/audio/EC/`.
 */
export async function buildPackageCutsceneAudio(repoDir: string): Promise<CutsceneCueMap> {
  const ffmpegBin = readEnvKey(repoDir, "FFMPEG") || join(repoDir, "tools", "ffmpeg.exe");
  const gta3Dir = readEnvKey(repoDir, "GTA3");
  const cacheDir = "D:\\EventideRadioCache\\the_package_act3";
  await ensureDir(cacheDir);

  const sourceCandidates = [
    join(cacheDir, "The Package.mp3"),
    ...(gta3Dir ? [join(gta3Dir, "audio", "EC", "The Package.mp3")] : []),
  ];
  let sourceMp3 = "";
  for (const cand of sourceCandidates) {
    try {
      if ((await Deno.stat(cand)).isFile) {
        sourceMp3 = cand;
        break;
      }
    } catch {
      // Try next candidate
    }
  }
  if (!sourceMp3) {
    throw new Error(`Source The Package.mp3 not found in ${sourceCandidates.join(" or ")}`);
  }

  // Extract 4 segments as 44.1kHz stereo WAVs on D:
  // 1) Phase 1+2: 0:00.00..2:30.25 (150.25s, plays 2:12 "Just give me what I came for" -> "then I'm out the door again")
  // 2) Phase 3 crescendo & solo + first 30s of 6:28 outro: 4:08.50..6:58.00 (248.50s..418.00s, 169.5s)
  // 3) Phase 4 outro loop (second 30s pass): 6:28.00..6:58.00 (388s..418s)
  // 4) Credits tail: 6:58.00..end (418s..end)
  const seg1 = join(cacheDir, "seg1_p1p2.wav");
  const seg2 = join(cacheDir, "seg2_p3_outro1.wav");
  const seg3 = join(cacheDir, "seg3_outro_30s.wav");
  const seg4 = join(cacheDir, "seg4_credits.wav");

  await runFfmpeg(ffmpegBin, ["-y", "-i", sourceMp3, "-ss", "0", "-t", "150.25", "-ar", "44100", "-ac", "2", seg1]);
  await runFfmpeg(ffmpegBin, ["-y", "-i", sourceMp3, "-ss", "248.50", "-t", "169.50", "-ar", "44100", "-ac", "2", seg2]);
  await runFfmpeg(ffmpegBin, ["-y", "-i", sourceMp3, "-ss", "388", "-t", "30", "-ar", "44100", "-ac", "2", seg3]);
  await runFfmpeg(ffmpegBin, ["-y", "-i", sourceMp3, "-ss", "418", "-ar", "44100", "-ac", "2", seg4]);

  const stitchedWav = join(cacheDir, "stitched_raw.wav");
  await runFfmpeg(ffmpegBin, [
    "-y",
    "-i", seg1,
    "-i", seg2,
    "-i", seg3,
    "-i", seg4,
    "-filter_complex",
    "[0:a][1:a]acrossfade=d=0.25:c1=tri:c2=tri[a01];" +
      "[a01][2:a]acrossfade=d=0.15:c1=tri:c2=tri[a02];" +
      "[a02][3:a]acrossfade=d=0.15:c1=tri:c2=tri[aout]",
    "-map", "[aout]",
    stitchedWav,
  ]);

  // Master at -3.0 dB peak ceiling with 1:1 linear gain (no downward compression)
  const peakDb = await probePeakDb(ffmpegBin, stitchedWav);
  const linearGainDb = -3.0 - peakDb;
  const masteredMp3Cache = join(cacheDir, "the_package_act3.mp3");
  await runFfmpeg(ffmpegBin, [
    "-y",
    "-i", stitchedWav,
    "-af", `volume=${linearGainDb.toFixed(2)}dB`,
    "-c:a", "libmp3lame",
    "-b:a", "320k",
    "-ar", "44100",
    masteredMp3Cache,
  ]);

  const creditsTailMs = await probeDurationMs(ffmpegBin, seg4);
  const cues = buildCutsceneCueMap({
    phase1And2Ms: 150_250,
    mainEditMs: 319_500,
    outroLoopMs: 60_000,
    creditsTailMs,
  });

  const distEcDir = join(repoDir, "dist", "audio", "EC");
  await ensureDir(distEcDir);
  await Deno.copyFile(masteredMp3Cache, join(distEcDir, "the_package_act3.mp3"));
  await Deno.writeTextFile(
    join(distEcDir, "the_package_cues.json"),
    JSON.stringify(cues, null, 2) + "\n",
  );

  if (gta3Dir) {
    const gta3EcDir = join(gta3Dir, "audio", "EC");
    await ensureDir(gta3EcDir);
    await Deno.copyFile(masteredMp3Cache, join(gta3EcDir, "the_package_act3.mp3"));
  }

  return cues;
}

if (import.meta.main) {
  const cues = await buildPackageCutsceneAudio(Deno.cwd());
  console.log("Built the_package_act3.mp3:", cues);
}
