// Build a custom GTA III radio station MP3 from a YouTube Music playlist:
//   1. Scrape playlist tracks (title, artist, album, duration) from YouTube Music
//   2. Search & download best matching audio files from Soulseek (slsk-client)
//   3. Trim edge silence & normalize each track with two-pass FFmpeg loudnorm
//   4. Stitch tracks with 1s crossfading
//   5. Master station bus (1:1 linear makeup gain to target LUFS + 3.0 dB headroom peak limit)
//   6. Export strict 192 kbps CBR MP3 and verify final loudness & peak headroom
//
// Usage:
//   deno task radio "https://music.youtube.com/playlist?list=PLLYZhT6hgrFE"
//   deno task radio "https://music.youtube.com/playlist?list=PLLYZhT6hgrFE" --dry-run
//   deno task radio "https://music.youtube.com/playlist?list=PLLYZhT6hgrFE" --skip-download --out=dist/radio/WTOK.mp3
//   deno task radio --from-dir=D:/EventideRadioCache/PLLYZhT6hgrFE/raw --out=dist/radio/WTOK.mp3
//   deno task radio --master=dist/radio/WKWS.mp3 --out=dist/radio/WKWS.mp3

import { ensureDir } from "@std/fs";
import { basename, dirname, extname, join, resolve } from "@std/path";
import {
  FileAttribute,
  type SearchResult,
  SlskClient,
} from "npm:slsk-client@^2.0.2";
import { dim, green, say } from "./log.ts";

interface PlaylistTrack {
  index: number;
  title: string;
  artist: string;
  album: string;
  durationText: string;
  durationSec: number | null;
  videoId: string | null;
}

interface ScrapedPlaylist {
  id: string;
  title: string;
  url: string;
  tracks: PlaylistTrack[];
}

interface CliOptions {
  playlist: string | null;
  fromDir: string | null;
  masterFile: string | null;
  out: string | null;
  cacheDir: string | null;
  ffmpeg: string;
  ffprobe: string | null;
  crossfadeSec: number;
  bitrateKbps: number;
  lufsTarget: number;
  headroomDb: number;
  trimSilence: boolean;
  silenceDb: number;
  slskPort: number | null;
  dryRun: boolean;
  drySearch: boolean;
  skipDownload: boolean;
  force: boolean;
  forceMp3: boolean;
  downloadOnly: boolean;
  searchTimeoutMs: number;
  searchDelayMs: number;
  maxTracks: number | null;
  onlyTracks: Set<number> | null;
}

const AUDIO_EXTENSIONS = new Set([
  ".flac",
  ".wav",
  ".aiff",
  ".aif",
  ".alac",
  ".m4a",
  ".mp3",
  ".ogg",
  ".opus",
  ".aac",
  ".wma",
]);

const LOSSLESS_EXTENSIONS = new Set([
  ".flac",
  ".wav",
  ".aiff",
  ".aif",
  ".alac",
]);

const UNWANTED_KEYWORDS = [
  "karaoke",
  "instrumental",
  "off vocal",
  "minus one",
  "backing track",
  "nightcore",
  "sped up",
  "slowed",
  "reverb",
  "8d audio",
  "tribute",
  "cover",
  "bootleg",
  "unplugged",
  "vocaloid",
  "utaite",
  "vtuber",
  "synthesizer v",
  "synthv",
  "utau",
  "cevio",
  "fandub",
  "music box",
  "chiptune",
  "8 bit",
  "tv size",
  "short ver",
  "piano ver",
  "acoustic ver",
  "acapella",
  "a capella",
  "midi",
  "ringtone",
];

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "from",
  "feat",
  "ft",
  "and",
  "of",
]);

function printUsage(): void {
  say.text(`
Usage:
  deno task radio <playlist-url-or-id> [options]
  deno task radio --from-dir=<audio-folder> --out=<output.mp3> [options]
  deno task radio --master=<audio-file> --out=<output.mp3> [options]

Options:
  --out=<path>              Output MP3 file (default: dist/radio/<playlist-slug>.mp3)
  --cache=<dir>             Working cache directory (default: D:\\EventideRadioCache\\<playlist-id> when D: exists, else .cache/radio/<playlist-id>)
  --from-dir=<dir>          Skip YouTube/Soulseek and stitch local audio files from <dir>
  --master=<path>           Re-master an existing stitched audio/MP3 file (1:1 ratio, peak headroom, CBR MP3)
  --ffmpeg=<path>           Path to ffmpeg.exe (overrides FFMPEG env var / PATH)
  --port=<number>           Soulseek incoming listen port (overrides SLSK_PORT env var)
  --crossfade=<sec>         Crossfade duration in seconds (default: 1)
  --bitrate=<kbps>          Output MP3 CBR bitrate in kbps (default: 192)
  --lufs=<db>               Target master integrated loudness in LUFS (default: -10.2)
  --headroom=<db>           Master peak headroom below 0.0 dBFS in dB (default: 3.0)
  --no-trim-silence         Keep leading/trailing silence instead of trimming before crossfade
  --silence-db=<db>         Edge silence trim threshold in dB (default: -45)
  --search-timeout=<ms>     Soulseek search collection window in ms (default: 5000)
  --search-delay=<ms>       Cooldown between Soulseek searches in ms (default: 3500)
  --max-tracks=<n>          Limit to the first N tracks (handy for quick tests)
  --tracks=<n,m,...>        Only process specific 1-based playlist track numbers
  --download-only           Stop after downloading raw tracks into <cache>/raw
  --dry-run                 Scrape playlist (add --search to also test Soulseek search)
  --search                  Used with --dry-run to preview Soulseek match candidates
  --skip-download           Reuse existing files in <cache>/raw without hitting Soulseek
  --force                   Re-download / re-normalize even if cached files already exist
  --help, -h                Show this help

Environment variables (.env):
  SLSK_USER                 Soulseek username (required for Soulseek search/download)
  SLSK_PASS                 Soulseek password (required for Soulseek search/download)
  SLSK_PORT                 Soulseek incoming listening port (optional, e.g. 62067)
  FFMPEG                    Full path to ffmpeg.exe (if not on PATH)
`);
}

function parseCliArgs(args: string[]): CliOptions {
  let playlist: string | null = null;
  let fromDir: string | null = null;
  let masterFile: string | null = null;
  let out: string | null = null;
  let cacheDir: string | null = null;
  let ffmpeg = Deno.env.get("FFMPEG")?.trim() || "ffmpeg";
  const envPortRaw = Deno.env.get("SLSK_PORT")?.trim();
  let slskPort: number | null = envPortRaw ? Number(envPortRaw) : null;
  let crossfadeSec = 1;
  let bitrateKbps = 192;
  let lufsTarget = -10.2;
  let headroomDb = 3.0;
  let trimSilence = true;
  let silenceDb = -45;
  let dryRun = false;
  let drySearch = false;
  let skipDownload = false;
  let force = false;
  let forceMp3 = false;
  let downloadOnly = false;
  let searchTimeoutMs = 5000;
  let searchDelayMs = 3500;
  let maxTracks: number | null = null;
  let onlyTracks: Set<number> | null = null;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") {
      printUsage();
      Deno.exit(0);
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--search") {
      drySearch = true;
    } else if (arg === "--skip-download") {
      skipDownload = true;
    } else if (arg === "--force") {
      force = true;
    } else if (arg === "--force-mp3") {
      forceMp3 = true;
    } else if (arg === "--download-only") {
      downloadOnly = true;
    } else if (arg === "--no-trim-silence") {
      trimSilence = false;
    } else if (arg.startsWith("--playlist=")) {
      playlist = arg.slice("--playlist=".length);
    } else if (arg.startsWith("--from-dir=")) {
      fromDir = arg.slice("--from-dir=".length);
    } else if (arg.startsWith("--master=")) {
      masterFile = arg.slice("--master=".length);
    } else if (arg.startsWith("--out=")) {
      out = arg.slice("--out=".length);
    } else if (arg.startsWith("--cache=")) {
      cacheDir = arg.slice("--cache=".length);
    } else if (arg.startsWith("--ffmpeg=")) {
      ffmpeg = arg.slice("--ffmpeg=".length);
    } else if (arg.startsWith("--port=")) {
      slskPort = Number(arg.slice("--port=".length));
    } else if (arg.startsWith("--crossfade=")) {
      crossfadeSec = Number(arg.slice("--crossfade=".length));
    } else if (arg.startsWith("--bitrate=")) {
      bitrateKbps = Number(arg.slice("--bitrate=".length));
    } else if (arg.startsWith("--lufs=")) {
      lufsTarget = Number(arg.slice("--lufs=".length));
    } else if (arg.startsWith("--headroom=")) {
      headroomDb = Number(arg.slice("--headroom=".length));
    } else if (arg.startsWith("--silence-db=")) {
      silenceDb = Number(arg.slice("--silence-db=".length));
    } else if (arg.startsWith("--search-timeout=")) {
      searchTimeoutMs = Number(arg.slice("--search-timeout=".length));
    } else if (arg.startsWith("--search-delay=")) {
      searchDelayMs = Number(arg.slice("--search-delay=".length));
    } else if (arg.startsWith("--max-tracks=")) {
      maxTracks = Number(arg.slice("--max-tracks=".length));
    } else if (arg.startsWith("--tracks=")) {
      const nums = arg
        .slice("--tracks=".length)
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      if (nums.length === 0) {
        throw new Error(`Invalid --tracks value: ${arg}`);
      }
      onlyTracks = new Set(nums);
    } else if (!arg.startsWith("-") && !playlist) {
      playlist = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!playlist && !fromDir && !masterFile) {
    printUsage();
    throw new Error(
      "Provide a YouTube Music playlist URL/ID, --from-dir, or --master.",
    );
  }
  if (!Number.isFinite(crossfadeSec) || crossfadeSec < 0) {
    throw new Error(`Invalid --crossfade value: ${crossfadeSec}`);
  }
  if (!Number.isFinite(bitrateKbps) || bitrateKbps <= 0) {
    throw new Error(`Invalid --bitrate value: ${bitrateKbps}`);
  }
  if (!Number.isFinite(lufsTarget) || lufsTarget > -1 || lufsTarget < -40) {
    throw new Error(`Invalid --lufs value: ${lufsTarget}`);
  }
  if (!Number.isFinite(headroomDb) || headroomDb < 0 || headroomDb > 24) {
    throw new Error(`Invalid --headroom value: ${headroomDb}`);
  }
  if (!Number.isFinite(silenceDb) || silenceDb > 0) {
    throw new Error(`Invalid --silence-db value: ${silenceDb}`);
  }
  if (
    slskPort !== null &&
    (!Number.isInteger(slskPort) || slskPort <= 0 || slskPort > 65535)
  ) {
    throw new Error(`Invalid Soulseek port: ${slskPort}`);
  }

  const ffprobe = resolveSiblingFfprobe(ffmpeg);

  return {
    playlist,
    fromDir,
    masterFile,
    out,
    cacheDir,
    ffmpeg,
    ffprobe,
    crossfadeSec,
    bitrateKbps,
    lufsTarget,
    headroomDb,
    trimSilence,
    silenceDb,
    slskPort,
    dryRun,
    drySearch,
    skipDownload,
    force,
    forceMp3,
    downloadOnly,
    searchTimeoutMs,
    searchDelayMs,
    maxTracks,
    onlyTracks,
  };
}

function isPortAvailable(port: number): boolean {
  try {
    const listener = Deno.listen({ port });
    listener.close();
    return true;
  } catch {
    return false;
  }
}

function resolveSiblingFfprobe(ffmpegBin: string): string | null {
  if (ffmpegBin.toLowerCase().endsWith("ffmpeg.exe")) {
    return ffmpegBin.slice(0, -10) + "ffprobe.exe";
  }
  if (ffmpegBin.toLowerCase().endsWith("ffmpeg")) {
    return ffmpegBin.slice(0, -6) + "ffprobe";
  }
  return "ffprobe";
}

async function resolveDefaultCacheRoot(key: string): Promise<string> {
  if (Deno.build.os === "windows") {
    try {
      const st = await Deno.stat("D:\\");
      if (st.isDirectory) {
        return join("D:\\EventideRadioCache", key);
      }
    } catch {
      // D: drive unavailable; fall back to local repo cache
    }
  }
  return resolve(join(".cache", "radio", key));
}

async function checkCDriveSpaceAndWarn(stage: string): Promise<void> {
  if (Deno.build.os !== "windows") return;
  try {
    const res = await runCommandCapture("powershell", [
      "-NoProfile",
      "-Command",
      "[int64](Get-PSDrive C).Free",
    ]);
    if (!res.ok) return;
    const freeBytes = Number(res.stdout.trim());
    if (Number.isFinite(freeBytes)) {
      const freeGb = freeBytes / (1024 * 1024 * 1024);
      if (freeGb < 2.0) {
        say.warn(
          `LOW DISK SPACE ON C: (${freeGb.toFixed(2)} GB free during ${stage}; threshold is 2.00 GB). Free space on C: before keeping more output files.`,
        );
      }
    }
  } catch {
    // Best-effort check only
  }
}

function sanitizeFileName(input: string, maxLen = 70): string {
  const cleaned = input
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  return (cleaned || "track").slice(0, maxLen).trim();
}

function slugify(input: string): string {
  return (
    input
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "radio-station"
  );
}

function formatDuration(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "?:??";
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function parseDurationText(text: string): number | null {
  const parts = text
    .trim()
    .split(":")
    .map((p) => Number(p));
  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some((n) => !Number.isFinite(n))
  ) {
    return null;
  }
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

// ============================================================================
// Step 1: Scrape YouTube Music Playlist
// ============================================================================

function extractPlaylistId(input: string): string {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed) && !trimmed.includes("http")) {
    return trimmed;
  }
  const url = new URL(trimmed);
  const listId = url.searchParams.get("list");
  if (!listId) {
    throw new Error(`Could not find ?list= parameter in URL: ${input}`);
  }
  return listId;
}

function unescapeJsSingleQuoted(raw: string): string {
  return raw.replace(
    /\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)/g,
    (_, seq: string) => {
      if (seq.startsWith("x")) {
        return String.fromCharCode(parseInt(seq.slice(1), 16));
      }
      if (seq.startsWith("u")) {
        return String.fromCharCode(parseInt(seq.slice(1), 16));
      }
      if (seq === "n") return "\n";
      if (seq === "r") return "\r";
      if (seq === "t") return "\t";
      return seq;
    },
  );
}

// deno-lint-ignore no-explicit-any
function runsToText(runs: any[] | undefined): string {
  if (!Array.isArray(runs)) return "";
  return runs
    .map((r) => r?.text ?? "")
    .join("")
    .trim();
}

// deno-lint-ignore no-explicit-any
function findNodes(root: any, keyName: string, out: any[] = []): any[] {
  if (!root || typeof root !== "object") return out;
  if (keyName in root && root[keyName] && typeof root[keyName] === "object") {
    out.push(root[keyName]);
  }
  if (Array.isArray(root)) {
    for (const item of root) findNodes(item, keyName, out);
  } else {
    for (const val of Object.values(root)) findNodes(val, keyName, out);
  }
  return out;
}

// deno-lint-ignore no-explicit-any
function extractTrackFromItem(item: any, index: number): PlaylistTrack | null {
  const r = item?.musicResponsiveListItemRenderer;
  if (!r) return null;

  const flexCols = Array.isArray(r.flexColumns) ? r.flexColumns : [];
  const colText = (idx: number): string =>
    runsToText(
      flexCols[idx]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs,
    );

  let title = colText(0);
  if (!title) return null;

  let artist = colText(1);
  if (artist.includes(" • ")) {
    artist = artist.split(" • ")[0].trim();
  }
  // Strip common YouTube upload suffixes before splitting
  const cleanedTitle = title
    .replace(
      /\s*[\(\[](?:hd|hq|official(?:\s+(?:video|audio|music\s+video))?|lyrics?|audio|full\s+song|hd\s+quality|high\s+quality)[\)\]]\s*/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();

  // If the title is formatted as "Real Artist - Real Title",
  // use the left side as artist and the right side as title
  const splitMatch = cleanedTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (splitMatch) {
    const left = splitMatch[1].trim();
    const right = splitMatch[2].trim();
    // Guard against titles that already have the real artist in col 1
    if (
      left &&
      right &&
      !normalizeForMatch(title).includes(" - " + normalizeForMatch(artist))
    ) {
      artist = left;
      title = right;
    }
  } else {
    title = cleanedTitle;
  }

  const album = colText(2);

  const fixedCols = Array.isArray(r.fixedColumns) ? r.fixedColumns : [];
  const durationText = runsToText(
    fixedCols[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs,
  );
  const durationSec = durationText ? parseDurationText(durationText) : null;

  const videoId: string | null =
    r.playlistItemData?.videoId ??
    r.overlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint
      ?.videoId ??
    null;

  return {
    index,
    title,
    artist,
    album,
    durationText,
    durationSec,
    videoId,
  };
}

async function scrapeYouTubeMusicPlaylist(
  playlistInput: string,
): Promise<ScrapedPlaylist> {
  const listId = extractPlaylistId(playlistInput);
  const url = `https://music.youtube.com/playlist?list=${encodeURIComponent(listId)}`;
  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

  const res = await fetch(url, {
    headers: {
      "User-Agent": ua,
      "Accept-Language": "en-US,en;q=0.9",
      Cookie: "SOCS=CAI",
    },
  });
  if (!res.ok) {
    throw new Error(`YouTube Music returned HTTP ${res.status} for ${url}`);
  }
  const html = await res.text();

  const browseMatch = html.match(
    /initialData\.push\(\{path:\s*'\\\/browse',\s*params:\s*JSON\.parse\('[^']*'\),\s*data:\s*'((?:\\.|[^'\\])*)'\}\)/,
  );
  if (!browseMatch) {
    throw new Error(
      "Could not locate playlist browse payload in YouTube Music HTML. Is the playlist public or unlisted?",
    );
  }

  const browseJson = JSON.parse(unescapeJsSingleQuoted(browseMatch[1]));

  const headerTitle =
    runsToText(
      findNodes(browseJson, "musicResponsiveHeaderRenderer")[0]?.title?.runs,
    ) ||
    runsToText(
      findNodes(browseJson, "musicDetailHeaderRenderer")[0]?.title?.runs,
    ) ||
    html.match(/<title>([^<]+)<\/title>/)?.[1]?.trim() ||
    listId;

  const shelves = findNodes(browseJson, "musicPlaylistShelfRenderer");
  if (shelves.length === 0) {
    throw new Error(
      `No playlist tracks shelf found for "${headerTitle}" (${listId}). Make sure the playlist is not private.`,
    );
  }

  const tracks: PlaylistTrack[] = [];
  const shelf = shelves[0];
  for (const item of shelf.contents ?? []) {
    const parsed = extractTrackFromItem(item, tracks.length + 1);
    if (parsed) tracks.push(parsed);
  }

  let continuationToken: string | undefined =
    shelf.continuations?.[0]?.nextContinuationData?.continuation;
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
  const clientVersion =
    html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ??
    "1.20240501.01.00";

  let pages = 0;
  while (continuationToken && apiKey && pages < 20) {
    pages++;
    const contUrl = `https://music.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}&continuation=${encodeURIComponent(continuationToken)}&type=next`;
    const contRes = await fetch(contUrl, {
      method: "POST",
      headers: {
        "User-Agent": ua,
        "Content-Type": "application/json",
        Origin: "https://music.youtube.com",
        Cookie: "SOCS=CAI",
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "WEB_REMIX",
            clientVersion,
          },
        },
      }),
    });
    if (!contRes.ok) break;
    const contJson = await contRes.json();
    const contShelf =
      contJson?.continuationContents?.musicPlaylistShelfContinuation;
    if (!contShelf?.contents?.length) break;
    for (const item of contShelf.contents) {
      const parsed = extractTrackFromItem(item, tracks.length + 1);
      if (parsed) tracks.push(parsed);
    }
    continuationToken =
      contShelf.continuations?.[0]?.nextContinuationData?.continuation;
  }

  return {
    id: listId,
    title: headerTitle,
    url,
    tracks,
  };
}

// ============================================================================
// Step 2: Soulseek Query Generation, Candidate Ranking & Download
// ============================================================================

function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(
      /[\\/_|.,:;!?'"`~()\[\]{}<>+*=&#@^$%。、「」『』【】・〜～-]+/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function hasKeywordWord(normalizedText: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\s)${escaped}s?(?:$|\\s)`).test(normalizedText);
}

function tokenize(text: string): string[] {
  return normalizeForMatch(text)
    .split(" ")
    .filter((t) => t.length >= 2);
}

function tokenizeSignificant(text: string): string[] {
  const all = tokenize(text);
  const filtered = all.filter((t) => !STOP_WORDS.has(t));
  return filtered.length > 0 ? filtered : all;
}

function buildSearchQueries(track: PlaylistTrack): string[] {
  const queries: string[] = [];
  const add = (q: string) => {
    const cleaned = q
      .replace(/[()\[\]{}"'!?。、・〜～]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned && !queries.includes(cleaned)) {
      queries.push(cleaned);
    }
  };

  const artistMain = track.artist
    .split(/\s*(?:feat\.?|ft\.?|&|,|×|\bfrom\b)\s*/i)[0]
    .replace(/^the\s+/i, "")
    .trim();
  const artistAlt = track.artist.match(/\bfrom\s+(.+)$/i)?.[1]?.trim() ?? null;

  const hyphenParts = track.title
    .split(/\s+[-–—]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (hyphenParts.length >= 2) {
    const asciiPart = hyphenParts.find((p) => /^[\x20-\x7e]+$/.test(p));
    const nonAsciiPart = hyphenParts.find((p) => /[^\x20-\x7e]/.test(p));
    if (asciiPart) add(`${artistMain} ${asciiPart}`);
    if (nonAsciiPart) add(`${artistMain} ${nonAsciiPart}`);
    if (artistAlt && asciiPart) add(`${artistAlt} ${asciiPart}`);
  } else {
    const strippedTitle = track.title
      .replace(
        /\s*\((?:feat\.?|ft\.?|with|from|ver\.?|version|remaster(?:ed)?|live)[^)]*\)/gi,
        "",
      )
      .trim();
    add(`${artistMain} ${strippedTitle}`);
    if (artistAlt) add(`${artistAlt} ${strippedTitle}`);
  }

  add(`${track.artist} ${hyphenParts[hyphenParts.length - 1] ?? track.title}`);

  return queries.slice(0, 3);
}

interface ScoredCandidate {
  result: SearchResult;
  score: number;
  isLive: boolean;
  ext: string;
  bitrate: number | undefined;
  durationSec: number | undefined;
  durationDiff: number | null;
}

function scoreCandidate(
  result: SearchResult,
  track: PlaylistTrack,
  forceMp3 = false,
): ScoredCandidate | null {
  const filePath = result.file ?? "";
  const ext = extname(filePath).toLowerCase();
  if (forceMp3) {
    if (ext !== ".mp3") return null;
  } else if (!AUDIO_EXTENSIONS.has(ext)) {
    return null;
  }
  if (result.size < 200_000) return null;

  const normalizedPath = normalizeForMatch(filePath);
  const titleNorm = normalizeForMatch(track.title);
  const artistNorm = normalizeForMatch(track.artist);
  const albumNorm = normalizeForMatch(track.album);

  for (const bad of UNWANTED_KEYWORDS) {
    if (
      hasKeywordWord(normalizedPath, bad) &&
      !hasKeywordWord(titleNorm, bad) &&
      !hasKeywordWord(artistNorm, bad) &&
      !hasKeywordWord(albumNorm, bad)
    ) {
      return null;
    }
  }

  const isLive =
    hasKeywordWord(normalizedPath, "live") ||
    hasKeywordWord(normalizedPath, "concert");
  const liveRequested =
    hasKeywordWord(titleNorm, "live") ||
    hasKeywordWord(artistNorm, "live") ||
    hasKeywordWord(albumNorm, "live") ||
    hasKeywordWord(titleNorm, "concert") ||
    hasKeywordWord(albumNorm, "concert");
  if (isLive && !liveRequested) {
    return null;
  }

  const hyphenParts = track.title
    .split(/\s+[-–—]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const titleTokenSets =
    hyphenParts.length >= 2
      ? hyphenParts.map((p) => tokenize(p)).filter((ts) => ts.length > 0)
      : [tokenize(track.title)];

  const rawStem = basename(filePath, ext);
  const baseStemNorm = normalizeForMatch(rawStem);
  const tailSeg = rawStem.split(/\s+[-–—]\s+/).pop() ?? rawStem;
  const tailStemNorm = normalizeForMatch(tailSeg);

  let bestBaseTitleRatio = 0;
  let bestPathTitleRatio = 0;
  for (const tokens of titleTokenSets) {
    if (tokens.length === 0) continue;
    const stemHits = tokens.filter((t) => baseStemNorm.includes(t)).length;
    bestBaseTitleRatio = Math.max(bestBaseTitleRatio, stemHits / tokens.length);
    const pathHits = tokens.filter((t) => normalizedPath.includes(t)).length;
    bestPathTitleRatio = Math.max(bestPathTitleRatio, pathHits / tokens.length);
  }
  if (bestPathTitleRatio < 0.5) return null;

  const artistTokens = tokenizeSignificant(
    track.artist.split(/\s*(?:feat\.?|ft\.?)\s*/i)[0],
  );
  const artistHits = artistTokens.filter((t) =>
    normalizedPath.includes(t),
  ).length;
  const artistRatio =
    artistTokens.length > 0 ? artistHits / artistTokens.length : 1;
  if (artistTokens.length > 0 && artistRatio === 0) return null;

  const durationSec = result.attribs[FileAttribute.Duration];
  let durationDiff: number | null = null;
  let durationScore = 0;
  if (
    track.durationSec !== null &&
    durationSec !== undefined &&
    durationSec > 0
  ) {
    durationDiff = Math.abs(track.durationSec - durationSec);
    if (durationDiff > 35) return null;
    if (durationDiff <= 2) durationScore = 60;
    else if (durationDiff <= 5) durationScore = 45;
    else if (durationDiff <= 10) durationScore = 25;
    else if (durationDiff <= 20) durationScore = 0;
    else durationScore = -30;
  }

  const bitrate = result.attribs[FileAttribute.Bitrate];
  const isVbr = result.attribs[FileAttribute.VBR] === 1;
  let qualityScore = 0;
  if (LOSSLESS_EXTENSIONS.has(ext)) {
    qualityScore = 80;
  } else if (ext === ".mp3") {
    if (bitrate !== undefined) {
      if (bitrate >= 320) qualityScore = 65;
      else if (bitrate >= 256) qualityScore = 52;
      else if (bitrate >= 192) qualityScore = isVbr ? 44 : 40;
      else if (bitrate >= 128) qualityScore = 10;
      else qualityScore = -40;
    } else {
      qualityScore = 20;
    }
  } else if (ext === ".m4a" || ext === ".opus" || ext === ".ogg") {
    qualityScore = bitrate && bitrate >= 192 ? 48 : 30;
  } else {
    qualityScore = 15;
  }

  const baseTitleMatch = titleTokenSets.some(
    (ts) => ts.length > 0 && ts.every((t) => baseStemNorm.includes(t)),
  );
  const tailTitleMatch = titleTokenSets.some(
    (ts) => ts.length > 0 && ts.every((t) => tailStemNorm.includes(t)),
  );
  const folderOnlyPenalty = bestBaseTitleRatio < 0.5 ? -120 : 0;

  const slotScore = result.slots
    ? 50
    : -(Math.min(result.queueLength ?? 5, 25) * 3);
  const speedScore = Math.min(Math.round((result.speed ?? 0) / 100_000), 15);
  const albumTokens = tokenizeSignificant(track.album);
  const albumBonus =
    albumTokens.length > 0 &&
    albumTokens.every((t) => normalizedPath.includes(t))
      ? 25
      : 0;

  const score =
    Math.round(bestBaseTitleRatio * 95) +
    Math.round(bestPathTitleRatio * 20) +
    Math.round(artistRatio * 55) +
    (baseTitleMatch ? 35 : 0) +
    (tailTitleMatch ? 25 : 0) +
    albumBonus +
    folderOnlyPenalty +
    durationScore +
    qualityScore +
    slotScore +
    speedScore;

  return {
    result,
    score,
    isLive,
    ext,
    bitrate,
    durationSec,
    durationDiff,
  };
}

class SearchRateLimiter {
  private lastDoneAt = 0;

  constructor(private readonly cooldownMs: number) {}

  async waitTurn(): Promise<void> {
    if (this.lastDoneAt > 0) {
      const elapsed = Date.now() - this.lastDoneAt;
      if (elapsed < this.cooldownMs) {
        await new Promise((r) => setTimeout(r, this.cooldownMs - elapsed));
      }
    }
  }

  markDone(): void {
    this.lastDoneAt = Date.now();
  }
}

async function searchBestCandidates(
  client: SlskClient,
  track: PlaylistTrack,
  searchTimeoutMs: number,
  limiter: SearchRateLimiter,
  forceMp3 = false,
): Promise<ScoredCandidate[]> {
  const queries = buildSearchQueries(track);
  const seenKey = new Set<string>();
  const candidates: ScoredCandidate[] = [];

  for (const query of queries) {
    await limiter.waitTurn();

    let rawResults: SearchResult[] = [];
    try {
      rawResults = await client.search({
        req: query,
        timeout: searchTimeoutMs,
      });
    } catch (err) {
      say.warn(
        `  Search error for "${query}": ${err instanceof Error ? err.message : err}`,
      );
      continue;
    } finally {
      limiter.markDone();
    }

    for (const r of rawResults) {
      const key = `${r.user}\0${r.file}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);

      const scored = scoreCandidate(r, track, forceMp3);
      if (scored) candidates.push(scored);
    }

    const hasSolidStudio = candidates.some(
      (c) => !c.isLive && c.result.slots && c.score >= 220,
    );
    if (hasSolidStudio) break;
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

async function findCachedRawTrack(
  rawDir: string,
  trackIndex: number,
): Promise<string | null> {
  const prefix = `${String(trackIndex).padStart(2, "0")}_`;
  try {
    for await (const entry of Deno.readDir(rawDir)) {
      if (!entry.isFile) continue;
      if (entry.name.startsWith(prefix) && !entry.name.endsWith(".part")) {
        const ext = extname(entry.name).toLowerCase();
        if (AUDIO_EXTENSIONS.has(ext)) {
          return join(rawDir, entry.name);
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function shortPeerPath(remotePath: string): string {
  const parts = remotePath.split(/[\\/]+/).filter(Boolean);
  return parts.length >= 2 ? parts.slice(-2).join("/") : remotePath;
}

async function downloadTrackFromCandidates(
  client: SlskClient,
  track: PlaylistTrack,
  candidates: ScoredCandidate[],
  rawDir: string,
  ffmpegBin: string,
): Promise<string | null> {
  const maxAttempts = Math.min(candidates.length, 6);
  const prefix = String(track.index).padStart(2, "0");
  const baseName = `${prefix}_${sanitizeFileName(track.artist, 30)}_-_${sanitizeFileName(track.title, 45)}`;

  for (let i = 0; i < maxAttempts; i++) {
    const c = candidates[i];
    const r = c.result;
    const destPath = join(rawDir, `${baseName}${c.ext}`);
    const partPath = `${destPath}.part`;

    const tagParts = [
      c.ext.slice(1).toUpperCase(),
      c.bitrate ? `${c.bitrate}k` : null,
      c.durationSec ? formatDuration(c.durationSec) : null,
      r.slots ? "free slot" : `queue:${r.queueLength ?? "?"}`,
    ].filter(Boolean);

    say.text(
      `  Attempt ${i + 1}/${maxAttempts}: ${r.user} — ${shortPeerPath(r.file)} ` +
        dim(`[${tagParts.join(", ")}, score=${c.score}]`),
    );

    try {
      await Deno.remove(partPath).catch(() => {});
      const dl = client.download({
        ...r,
        path: partPath,
        timeout: 35_000,
        signal: AbortSignal.timeout(120_000),
      });

      const finished = await dl;
      const stat = await Deno.stat(finished.path);
      if (stat.size < 100_000) {
        throw new Error(`Downloaded file too small (${stat.size} bytes)`);
      }

      const valid = await verifyDecodableAudio(ffmpegBin, partPath);
      if (!valid) {
        throw new Error("FFmpeg failed to decode downloaded file");
      }

      await Deno.rename(partPath, destPath);
      return destPath;
    } catch (err) {
      await Deno.remove(partPath).catch(() => {});
      say.warn(
        `  Candidate failed (${err instanceof Error ? err.message : String(err)})`,
      );
    }
  }

  return null;
}

// ============================================================================
// Step 3: FFmpeg Verification, Normalization, Crossfade, Mastering & MP3
// ============================================================================

async function runCommandCapture(
  cmd: string,
  args: string[],
): Promise<{ ok: boolean; code: number; stdout: string; stderr: string }> {
  const command = new Deno.Command(cmd, {
    args,
    stdout: "piped",
    stderr: "piped",
  });
  const out = await command.output();
  const decoder = new TextDecoder();
  return {
    ok: out.success,
    code: out.code,
    stdout: decoder.decode(out.stdout),
    stderr: decoder.decode(out.stderr),
  };
}

async function assertFfmpegAvailable(ffmpegBin: string): Promise<void> {
  try {
    const res = await runCommandCapture(ffmpegBin, ["-version"]);
    if (!res.ok) {
      throw new Error(`ffmpeg exited with code ${res.code}`);
    }
    const firstLine = res.stdout.split(/\r?\n/)[0] ?? "ffmpeg ok";
    say.info(`Using ${firstLine}`);
  } catch (err) {
    throw new Error(
      `Could not run "${ffmpegBin}". Set FFMPEG in .env or pass --ffmpeg=<path-to-ffmpeg.exe>. (${err instanceof Error ? err.message : err})`,
    );
  }
}

async function verifyDecodableAudio(
  ffmpegBin: string,
  filePath: string,
): Promise<boolean> {
  try {
    const res = await runCommandCapture(ffmpegBin, [
      "-hide_banner",
      "-nostdin",
      "-v",
      "error",
      "-t",
      "2",
      "-i",
      filePath,
      "-vn",
      "-f",
      "null",
      "-",
    ]);
    return res.ok;
  } catch {
    return true;
  }
}

async function probeAudioDuration(
  ffmpegBin: string,
  ffprobeBin: string | null,
  filePath: string,
): Promise<number | null> {
  if (ffprobeBin) {
    try {
      const res = await runCommandCapture(ffprobeBin, [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ]);
      if (res.ok) {
        const val = Number(res.stdout.trim());
        if (Number.isFinite(val) && val > 0) return val;
      }
    } catch {
      // fall through to ffmpeg stderr parse
    }
  }

  const res = await runCommandCapture(ffmpegBin, [
    "-hide_banner",
    "-nostdin",
    "-i",
    filePath,
  ]);
  const m = res.stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

interface LoudnormStats {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

function parseLoudnormStats(stderr: string): LoudnormStats | null {
  const blocks = [...stderr.matchAll(/\{[\s\S]*?"input_i"[\s\S]*?\}/g)];
  if (blocks.length === 0) return null;
  try {
    const parsed = JSON.parse(blocks[blocks.length - 1][0]);
    const numericFields = [
      parsed.input_i,
      parsed.input_tp,
      parsed.input_lra,
      parsed.input_thresh,
      parsed.target_offset,
    ];
    if (numericFields.some((v) => !Number.isFinite(Number(v)))) {
      return null;
    }
    return parsed as LoudnormStats;
  } catch {
    return null;
  }
}

interface Ebur128Stats {
  integratedLufs: number;
  lra: number;
  samplePeakDbfs: number;
}

function parseEbur128Summary(stderr: string): Ebur128Stats | null {
  const idx = stderr.lastIndexOf("Summary:");
  const tail = idx >= 0 ? stderr.slice(idx) : stderr;
  const iMatch = tail.match(/I:\s*([+-]?\d+(?:\.\d+)?)\s*LUFS/);
  const lraMatch = tail.match(/LRA:\s*([+-]?\d+(?:\.\d+)?)\s*LU/);
  const peakMatch = tail.match(
    /Sample peak:[\s\S]*?Peak:\s*([+-]?\d+(?:\.\d+)?)\s*dBFS/,
  );
  if (!iMatch || !lraMatch || !peakMatch) return null;
  return {
    integratedLufs: Number(iMatch[1]),
    lra: Number(lraMatch[1]),
    samplePeakDbfs: Number(peakMatch[1]),
  };
}

async function measureStationLoudness(
  ffmpegBin: string,
  inputPath: string,
  preFilter?: string,
): Promise<Ebur128Stats> {
  const filter = preFilter
    ? `${preFilter},ebur128=peak=sample`
    : "ebur128=peak=sample";
  const res = await runCommandCapture(ffmpegBin, [
    "-hide_banner",
    "-nostdin",
    "-i",
    inputPath,
    "-vn",
    "-af",
    filter,
    "-f",
    "null",
    "-",
  ]);
  if (!res.ok) {
    throw new Error(
      `ebur128 loudness scan failed on ${basename(inputPath)}:\n${res.stderr}`,
    );
  }
  const stats = parseEbur128Summary(res.stderr);
  if (!stats) {
    throw new Error(
      `Could not parse ebur128 summary for ${basename(inputPath)}.`,
    );
  }
  return stats;
}

function buildLinearLimiterChain(gainDb: number, limitDb: number): string {
  const limitLinear = Math.pow(10, limitDb / 20);
  const gainPrefix =
    Math.abs(gainDb) >= 0.01 ? `volume=${gainDb.toFixed(3)}dB,` : "";
  // level_in=1:level_out=1:level=false enforces a strict 1:1 loudness ratio
  // below the brickwall ceiling with zero automatic loudness normalization.
  return `${gainPrefix}alimiter=level_in=1:level_out=1:limit=${limitLinear.toFixed(6)}:attack=5:release=50:level=false:asc=true`;
}

interface MasterPlan {
  filter: string;
  inputStats: Ebur128Stats;
  gainDb: number;
  limitDb: number;
  predictedStats: Ebur128Stats;
}

async function computeStationMasterFilter(
  ffmpegBin: string,
  inputPath: string,
  targetLufs: number,
  headroomDb: number,
): Promise<MasterPlan> {
  const inputStats = await measureStationLoudness(ffmpegBin, inputPath);
  const initialGainDb = targetLufs - inputStats.integratedLufs;
  // Reserve 1.0 dB for 192 kbps MP3 MDCT quantization reconstruction overshoot when headroom > 0
  // so the final encoded MP3 stays cleanly below 0.0 dBFS without clipping.
  const limitDb = headroomDb > 0 ? -(headroomDb + 1.0) : 0.0;

  if (inputStats.samplePeakDbfs + initialGainDb <= limitDb) {
    const filter = buildLinearLimiterChain(initialGainDb, limitDb);
    return {
      filter,
      inputStats,
      gainDb: initialGainDb,
      limitDb,
      predictedStats: {
        integratedLufs: targetLufs,
        lra: inputStats.lra,
        samplePeakDbfs: inputStats.samplePeakDbfs + initialGainDb,
      },
    };
  }

  const probeFilter = buildLinearLimiterChain(initialGainDb, limitDb);
  const afterInitial = await measureStationLoudness(
    ffmpegBin,
    inputPath,
    probeFilter,
  );
  const trimDelta = Math.max(
    -2.0,
    Math.min(2.5, targetLufs - afterInitial.integratedLufs),
  );
  const finalGainDb = initialGainDb + trimDelta;
  const filter = buildLinearLimiterChain(finalGainDb, limitDb);
  return {
    filter,
    inputStats,
    gainDb: finalGainDb,
    limitDb,
    predictedStats: {
      integratedLufs: afterInitial.integratedLufs + trimDelta * 0.85,
      lra: afterInitial.lra,
      samplePeakDbfs: Math.min(afterInitial.samplePeakDbfs, limitDb),
    },
  };
}

function buildEdgeTrimFilter(silenceDb: number): string {
  const step = `silenceremove=start_periods=1:start_duration=0.05:start_threshold=${silenceDb}dB:detection=rms`;
  return `${step},areverse,${step},areverse`;
}

async function normalizeTrackTwoPass(
  ffmpegBin: string,
  inputPath: string,
  outputWavPath: string,
  lufsTarget: number,
  trimSilence: boolean,
  silenceDb: number,
  force: boolean,
): Promise<void> {
  if (!force) {
    try {
      const existing = await Deno.stat(outputWavPath);
      if (existing.isFile && existing.size > 44_100) {
        return;
      }
    } catch {
      // Not cached yet
    }
  }

  const trimPrefix = trimSilence ? `${buildEdgeTrimFilter(silenceDb)},` : "";
  const targetFilter = `loudnorm=I=${lufsTarget}:TP=-2.0:LRA=11`;
  const pass1 = await runCommandCapture(ffmpegBin, [
    "-hide_banner",
    "-nostdin",
    "-i",
    inputPath,
    "-vn",
    "-af",
    `${trimPrefix}${targetFilter}:print_format=json`,
    "-f",
    "null",
    "-",
  ]);
  if (!pass1.ok) {
    throw new Error(
      `loudnorm pass 1 failed on ${basename(inputPath)}:\n${pass1.stderr}`,
    );
  }

  const stats = parseLoudnormStats(pass1.stderr);
  const loudnormPass2 = stats
    ? `${targetFilter}:measured_I=${stats.input_i}:measured_LRA=${stats.input_lra}:measured_TP=${stats.input_tp}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true`
    : targetFilter;

  const tmpWav = `${outputWavPath}.tmp.wav`;
  const pass2 = await runCommandCapture(ffmpegBin, [
    "-hide_banner",
    "-nostdin",
    "-y",
    "-i",
    inputPath,
    "-vn",
    "-ar",
    "44100",
    "-ac",
    "2",
    "-af",
    `${trimPrefix}${loudnormPass2}`,
    "-c:a",
    "pcm_s16le",
    tmpWav,
  ]);
  if (!pass2.ok) {
    await Deno.remove(tmpWav).catch(() => {});
    throw new Error(
      `loudnorm pass 2 failed on ${basename(inputPath)}:\n${pass2.stderr}`,
    );
  }
  await Deno.rename(tmpWav, outputWavPath);
}

async function crossfadeGroup(
  ffmpegBin: string,
  inputPaths: string[],
  outWavPath: string,
  crossfadeSec: number,
): Promise<void> {
  if (inputPaths.length === 1) {
    await Deno.copyFile(inputPaths[0], outWavPath);
    return;
  }

  const args: string[] = ["-hide_banner", "-nostdin", "-y"];
  for (const p of inputPaths) {
    args.push("-i", p);
  }

  if (crossfadeSec <= 0) {
    const labels = inputPaths.map((_, i) => `[${i}:a]`).join("");
    args.push(
      "-filter_complex",
      `${labels}concat=n=${inputPaths.length}:v=0:a=1[out]`,
    );
  } else {
    const filters: string[] = [];
    let prevLabel = "[0:a]";
    for (let i = 1; i < inputPaths.length; i++) {
      const outLabel = i === inputPaths.length - 1 ? "[out]" : `[cf${i}]`;
      filters.push(
        `${prevLabel}[${i}:a]acrossfade=d=${crossfadeSec}:c1=tri:c2=tri${outLabel}`,
      );
      prevLabel = outLabel;
    }
    args.push("-filter_complex", filters.join(";"));
  }

  args.push(
    "-map",
    "[out]",
    "-ar",
    "44100",
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    outWavPath,
  );

  const res = await runCommandCapture(ffmpegBin, args);
  if (!res.ok) {
    throw new Error(`FFmpeg crossfade failed:\n${res.stderr}`);
  }
}

async function stitchWithCrossfadeTree(
  ffmpegBin: string,
  wavTracks: string[],
  workDir: string,
  crossfadeSec: number,
): Promise<string> {
  if (wavTracks.length === 0) {
    throw new Error("No normalized tracks to stitch.");
  }
  if (wavTracks.length === 1) {
    return wavTracks[0];
  }

  const batchSize = 8;
  let currentLevel = wavTracks;
  let round = 0;

  while (currentLevel.length > 1) {
    round++;
    const nextLevel: string[] = [];
    for (let i = 0; i < currentLevel.length; i += batchSize) {
      const slice = currentLevel.slice(i, i + batchSize);
      if (slice.length === 1) {
        nextLevel.push(slice[0]);
        continue;
      }
      const batchOut = join(
        workDir,
        `merge_r${round}_b${Math.floor(i / batchSize)}.wav`,
      );
      await crossfadeGroup(ffmpegBin, slice, batchOut, crossfadeSec);
      nextLevel.push(batchOut);
    }
    currentLevel = nextLevel;
  }

  return currentLevel[0];
}

async function encodeCbrMp3(
  ffmpegBin: string,
  inputAudioPath: string,
  outMp3Path: string,
  bitrateKbps: number,
  tempWorkDir: string,
  audioFilter?: string,
): Promise<void> {
  await ensureDir(tempWorkDir);
  const tmpMp3 = join(tempWorkDir, `${basename(outMp3Path)}.tmp.mp3`);
  const args = ["-hide_banner", "-nostdin", "-y", "-i", inputAudioPath, "-vn"];
  if (audioFilter) {
    args.push("-af", audioFilter);
  }
  args.push(
    "-map_metadata",
    "-1",
    "-ar",
    "44100",
    "-ac",
    "2",
    "-c:a",
    "libmp3lame",
    "-b:a",
    `${bitrateKbps}k`,
    "-compression_level",
    "7",
    "-write_xing",
    "0",
    tmpMp3,
  );
  const res = await runCommandCapture(ffmpegBin, args);
  if (!res.ok) {
    await Deno.remove(tmpMp3).catch(() => {});
    throw new Error(`MP3 encode failed:\n${res.stderr}`);
  }
  await checkCDriveSpaceAndWarn("moving compiled MP3");
  await ensureDir(dirname(outMp3Path));
  await Deno.copyFile(tmpMp3, outMp3Path);
  await Deno.remove(tmpMp3).catch(() => {});
}

// ============================================================================
// Main Pipeline
// ============================================================================

async function collectLocalAudioFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (!entry.isFile || entry.name.endsWith(".part")) continue;
    if (AUDIO_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      files.push(join(dir, entry.name));
    }
  }
  files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return files;
}

async function main(): Promise<void> {
  const opts = parseCliArgs(Deno.args);
  await checkCDriveSpaceAndWarn("startup");

  let cacheRoot: string;
  let defaultOutPath: string;
  let busInputPath: string;

  if (opts.masterFile) {
    await assertFfmpegAvailable(opts.ffmpeg);
    busInputPath = resolve(opts.masterFile);
    const stem = slugify(basename(busInputPath, extname(busInputPath)));
    cacheRoot = opts.cacheDir
      ? resolve(opts.cacheDir)
      : await resolveDefaultCacheRoot(`master-${stem}`);
    defaultOutPath = busInputPath.toLowerCase().endsWith(".mp3")
      ? busInputPath
      : resolve(join("dist", "radio", `${stem}.mp3`));
    say.heading(`Mastering existing audio -> ${busInputPath}`);
  } else {
    let rawFiles: string[] = [];

    if (opts.fromDir) {
      const absDir = resolve(opts.fromDir);
      rawFiles = await collectLocalAudioFiles(absDir);
      if (rawFiles.length === 0) {
        throw new Error(`No audio files found in ${absDir}`);
      }
      if (opts.maxTracks !== null) {
        rawFiles = rawFiles.slice(0, opts.maxTracks);
      }
      cacheRoot = opts.cacheDir
        ? resolve(opts.cacheDir)
        : await resolveDefaultCacheRoot(slugify(basename(absDir)));
      defaultOutPath = resolve(
        join("dist", "radio", `${slugify(basename(absDir))}.mp3`),
      );
      say.heading(
        `Loaded ${rawFiles.length} local audio file(s) from ${absDir}`,
      );
    } else {
      const playlistId = extractPlaylistId(opts.playlist!);
      cacheRoot = opts.cacheDir
        ? resolve(opts.cacheDir)
        : await resolveDefaultCacheRoot(playlistId);
      const rawDir = join(cacheRoot, "raw");
      await ensureDir(rawDir);

      say.heading(`1. Scraping YouTube Music playlist (${playlistId})...`);
      const scraped = await scrapeYouTubeMusicPlaylist(opts.playlist!);
      if (opts.onlyTracks !== null) {
        scraped.tracks = scraped.tracks.filter((t) =>
          opts.onlyTracks!.has(t.index),
        );
      }
      if (opts.maxTracks !== null) {
        scraped.tracks = scraped.tracks.slice(0, opts.maxTracks);
      }

      await Deno.writeTextFile(
        join(cacheRoot, "tracks.json"),
        JSON.stringify(scraped, null, 2),
      );
      say.done(`Found "${scraped.title}" — ${scraped.tracks.length} track(s)`);
      for (const t of scraped.tracks) {
        say.text(
          `  ${String(t.index).padStart(2, "0")}. ${t.artist} — ${t.title} ` +
            dim(
              `(${t.durationText || "?:??"}${t.album ? ` • ${t.album}` : ""})`,
            ),
        );
      }

      defaultOutPath = resolve(
        join("dist", "radio", `${slugify(scraped.title)}.mp3`),
      );

      if (opts.dryRun && !opts.drySearch) {
        say.pass(
          `Dry run complete. Track list saved to ${join(cacheRoot, "tracks.json")}`,
        );
        return;
      }

      if (opts.skipDownload && !opts.dryRun) {
        rawFiles = await collectLocalAudioFiles(rawDir);
        if (rawFiles.length === 0) {
          throw new Error(
            `--skip-download set, but no cached files in ${rawDir}`,
          );
        }
        if (opts.onlyTracks !== null) {
          rawFiles = rawFiles.filter((f) => {
            const num = Number(basename(f).slice(0, 2));
            return opts.onlyTracks!.has(num);
          });
        }
        if (opts.maxTracks !== null) {
          rawFiles = rawFiles.slice(0, opts.maxTracks);
        }
        say.info(`Reusing ${rawFiles.length} cached file(s) from ${rawDir}`);
      } else {
        const user = Deno.env.get("SLSK_USER")?.trim();
        const pass = Deno.env.get("SLSK_PASS")?.trim();
        if (!user || !pass) {
          throw new Error(
            "Missing SLSK_USER / SLSK_PASS in .env (required for Soulseek search/download).",
          );
        }

        if (!opts.dryRun) {
          await assertFfmpegAvailable(opts.ffmpeg);
        }

        let incomingPort: number | undefined;
        if (opts.slskPort !== null) {
          if (isPortAvailable(opts.slskPort)) {
            incomingPort = opts.slskPort;
          } else {
            say.warn(
              `Port ${opts.slskPort} is busy (desktop client running?); falling back to default port.`,
            );
          }
        }

        say.heading("2. Connecting to Soulseek & searching tracks...");
        const client = new SlskClient({
          reconnect: false,
          timeout: 10_000,
          downloadRetries: 1,
          transferTimeout: 30_000,
          ...(incomingPort ? { incomingPort } : {}),
        });

        const limiter = new SearchRateLimiter(opts.searchDelayMs);
        const failedTracks: PlaylistTrack[] = [];

        try {
          await client.login(user, pass);
          say.done(
            `Logged into Soulseek as ${user} (listen port ${client.incomingPort})`,
          );

          for (const track of scraped.tracks) {
            if (!opts.force && !opts.dryRun) {
              const cached = await findCachedRawTrack(rawDir, track.index);
              if (cached) {
                say.skip(
                  `[${String(track.index).padStart(2, "0")}/${scraped.tracks.length}] Cached: ${basename(cached)}`,
                );
                rawFiles.push(cached);
                continue;
              }
            }

            say.info(
              `[${String(track.index).padStart(2, "0")}/${scraped.tracks.length}] Searching: ${track.artist} — ${track.title}`,
            );
            const candidates = await searchBestCandidates(
              client,
              track,
              opts.searchTimeoutMs,
              limiter,
              opts.forceMp3,
            );

            if (candidates.length === 0) {
              say.warn(`  No suitable Soulseek matches found.`);
              failedTracks.push(track);
              continue;
            }

            if (opts.dryRun) {
              for (const c of candidates.slice(0, 3)) {
                say.text(
                  `  [score=${c.score}] ${c.result.user}: ${shortPeerPath(c.result.file)} ` +
                    dim(
                      `(${c.ext.slice(1)}, ${c.bitrate ?? "?"}k, ${formatDuration(c.durationSec ?? null)}, slots=${c.result.slots})`,
                    ),
                );
              }
              continue;
            }

            const downloaded = await downloadTrackFromCandidates(
              client,
              track,
              candidates,
              rawDir,
              opts.ffmpeg,
            );
            if (downloaded) {
              say.done(`  Downloaded -> ${basename(downloaded)}`);
              rawFiles.push(downloaded);
            } else {
              say.warn(`  All top candidates failed for "${track.title}".`);
              failedTracks.push(track);
            }
          }
        } finally {
          client.destroy();
        }

        if (opts.dryRun) {
          say.pass("Dry search complete.");
          return;
        }

        if (failedTracks.length > 0) {
          await Deno.writeTextFile(
            join(cacheRoot, "missing.json"),
            JSON.stringify(failedTracks, null, 2),
          );
          say.warn(
            `${failedTracks.length} track(s) could not be downloaded (saved to ${join(cacheRoot, "missing.json")}).`,
          );
        }

        if (rawFiles.length === 0) {
          throw new Error("No tracks were downloaded successfully.");
        }

        if (opts.downloadOnly) {
          say.pass(`Download-only complete -> ${rawDir}`);
          return;
        }
      }
    }

    await assertFfmpegAvailable(opts.ffmpeg);

    const normDir = join(cacheRoot, "norm");
    const mergeDir = join(cacheRoot, "merge");
    await ensureDir(normDir);
    await ensureDir(mergeDir);

    const trackLufs = Math.min(opts.lufsTarget, -14.0);
    const trimNote = opts.trimSilence ? `, edge-trim ${opts.silenceDb} dB` : "";
    say.heading(
      `3. Pre-leveling ${rawFiles.length} track(s) (linear loudnorm I=${trackLufs} LUFS${trimNote})...`,
    );
    const normWavs: string[] = [];
    for (let i = 0; i < rawFiles.length; i++) {
      const rawPath = rawFiles[i];
      const wavName = `${String(i + 1).padStart(2, "0")}_${sanitizeFileName(basename(rawPath, extname(rawPath)), 60)}.wav`;
      const wavPath = join(normDir, wavName);
      say.text(
        `  [${String(i + 1).padStart(2, "0")}/${rawFiles.length}] ${basename(rawPath)}`,
      );
      await normalizeTrackTwoPass(
        opts.ffmpeg,
        rawPath,
        wavPath,
        trackLufs,
        opts.trimSilence,
        opts.silenceDb,
        opts.force,
      );
      normWavs.push(wavPath);
    }

    say.heading(
      `4. Stitching ${normWavs.length} track(s) with ${opts.crossfadeSec}s crossfades...`,
    );
    busInputPath = await stitchWithCrossfadeTree(
      opts.ffmpeg,
      normWavs,
      mergeDir,
      opts.crossfadeSec,
    );
  }

  const mergeDir = join(cacheRoot, "merge");
  await ensureDir(mergeDir);

  say.heading(
    `5. Mastering station bus (1:1 ratio, target I=${opts.lufsTarget.toFixed(1)} LUFS, -${opts.headroomDb.toFixed(1)} dB headroom)...`,
  );
  const masterPlan = await computeStationMasterFilter(
    opts.ffmpeg,
    busInputPath,
    opts.lufsTarget,
    opts.headroomDb,
  );
  const gainSign = masterPlan.gainDb >= 0 ? "+" : "";
  say.info(
    `  Input: I=${masterPlan.inputStats.integratedLufs.toFixed(1)} LUFS, Peak=${masterPlan.inputStats.samplePeakDbfs.toFixed(1)} dBFS -> ` +
      `Gain=${gainSign}${masterPlan.gainDb.toFixed(2)} dB, Ceiling=${masterPlan.limitDb.toFixed(2)} dBFS (1:1 below limit)`,
  );

  const outMp3 = resolve(opts.out ?? defaultOutPath);
  say.heading(
    `6. Encoding mastered strict ${opts.bitrateKbps} kbps CBR MP3 -> ${outMp3}...`,
  );
  await encodeCbrMp3(
    opts.ffmpeg,
    busInputPath,
    outMp3,
    opts.bitrateKbps,
    mergeDir,
    masterPlan.filter,
  );

  const outStat = await Deno.stat(outMp3);
  const finalDuration = await probeAudioDuration(
    opts.ffmpeg,
    opts.ffprobe,
    outMp3,
  );
  const finalStats = await measureStationLoudness(opts.ffmpeg, outMp3);
  const sizeMb = (outStat.size / (1024 * 1024)).toFixed(2);
  say.pass(
    `Built ${outMp3} (${green(formatDuration(finalDuration))}, ${sizeMb} MB, ${opts.bitrateKbps} kbps CBR, ` +
      `I=${finalStats.integratedLufs.toFixed(1)} LUFS, LRA=${finalStats.lra.toFixed(1)} LU, Peak=${finalStats.samplePeakDbfs.toFixed(1)} dBFS)`,
  );
}

if (import.meta.main) {
  try {
    await main();
    Deno.exit(0);
  } catch (err) {
    say.error(err instanceof Error ? err.message : String(err));
    Deno.exit(1);
  }
}
