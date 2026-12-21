import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const specificationPath = path.join(scriptDir, "fixture-spec.json");
const args = process.argv.slice(2);
const outputFlag = args.indexOf("--out");
if (outputFlag < 0 || !args[outputFlag + 1]) {
  throw new Error(
    "Usage: node scripts/source-clock-evaluation/generate-fixtures.mjs --out <new-directory> [--force]",
  );
}

const outputDir = path.resolve(args[outputFlag + 1]);
const force = args.includes("--force");
const spec = JSON.parse(await readFile(specificationPath, "utf8"));
const maxDurationSec = Math.max(...spec.fixtures.map((fixture) => fixture.durationSec));
if (maxDurationSec > spec.limits.maxDurationSec) {
  throw new Error("Fixture specification exceeds its declared duration bound.");
}

await mkdir(outputDir, { recursive: true });
const existingEntries = await readdir(outputDir);
if (existingEntries.length > 0 && !force) {
  throw new Error("Output directory is not empty. Use --force to overwrite only generated files.");
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function runOrThrow(command, commandArgs) {
  const result = run(command, commandArgs);
  if (result.status !== 0) {
    throw new Error(`${command} failed (${result.status}): ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function parseTimeBase(value) {
  const match = /^(-?\d+)\/(\d+)$/.exec(value ?? "");
  if (!match) return null;
  return { numerator: Number(match[1]), denominator: Number(match[2]) };
}

function ticksToSeconds(ticks, timeBase) {
  if (ticks === null || ticks === undefined || !timeBase) return null;
  const tickValue = BigInt(ticks);
  return Number(tickValue * BigInt(timeBase.numerator)) / timeBase.denominator;
}

function compareTicks(left, right) {
  const leftTicks = BigInt(left);
  const rightTicks = BigInt(right);
  return leftTicks < rightTicks ? -1 : leftTicks > rightTicks ? 1 : 0;
}

function getPacketGaps(packets) {
  const ordered = packets
    .filter(
      (packet) =>
        packet.pts !== undefined &&
        packet.pts !== null &&
        packet.duration !== undefined &&
        packet.duration !== null,
    )
    .map((packet) => ({ pts: BigInt(packet.pts), duration: BigInt(packet.duration) }))
    .sort((a, b) => compareTicks(a.pts, b.pts));
  const gaps = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const deltaTicks = ordered[index].pts - (ordered[index - 1].pts + ordered[index - 1].duration);
    if (deltaTicks > 0n)
      gaps.push({ afterPacket: index - 1, beforePacket: index, deltaTicks: `${deltaTicks}` });
  }
  return gaps;
}

function summarizeTrack(stream, probe) {
  const timeBase = parseTimeBase(stream.time_base);
  const records = probe.packets_and_frames ?? [];
  const packets = records.filter(
    (record) => record.type === "packet" && record.stream_index === stream.index,
  );
  const frames = records.filter(
    (record) => record.type === "frame" && record.stream_index === stream.index,
  );
  const firstPacket = packets
    .filter((packet) => packet.pts !== undefined && packet.pts !== null)
    .sort((a, b) => compareTicks(a.pts, b.pts))[0];
  const firstFrame = frames
    .filter(
      (frame) => frame.best_effort_timestamp !== undefined && frame.best_effort_timestamp !== null,
    )
    .sort((a, b) => compareTicks(a.best_effort_timestamp, b.best_effort_timestamp))[0];
  const lastFrame = frames
    .filter(
      (frame) => frame.best_effort_timestamp !== undefined && frame.best_effort_timestamp !== null,
    )
    .sort((a, b) => compareTicks(a.best_effort_timestamp, b.best_effort_timestamp))
    .at(-1);
  const firstFrameSideData = firstFrame?.side_data_list ?? [];
  const lastFrameSideData = lastFrame?.side_data_list ?? [];
  const firstPacketSideData = firstPacket?.side_data_list ?? [];
  const skipSamples = firstFrameSideData.reduce(
    (sum, entry) => sum + Number(entry.skip_samples ?? 0),
    0,
  );
  const packetSkipSamples = firstPacketSideData.reduce(
    (sum, entry) => sum + Number(entry.skip_samples ?? 0),
    0,
  );
  const discardPadding = lastFrameSideData.reduce(
    (sum, entry) => sum + Number(entry.discard_padding ?? 0),
    0,
  );
  const sampleRate = Number(stream.sample_rate) || null;

  return {
    index: stream.index,
    type: stream.codec_type,
    codec: stream.codec_name,
    timeBase: stream.time_base ?? null,
    startPts: stream.start_pts === undefined ? null : `${stream.start_pts}`,
    startTimeSec: stream.start_time === undefined ? null : Number(stream.start_time),
    durationTicks: stream.duration_ts === undefined ? null : `${stream.duration_ts}`,
    durationSec: stream.duration === undefined ? null : Number(stream.duration),
    sampleRateHz: sampleRate,
    channelCount: stream.channels ?? null,
    initialPaddingSamples: stream.initial_padding ?? null,
    codecDelaySamples:
      Number(stream.initial_padding) > 0
        ? Number(stream.initial_padding)
        : packetSkipSamples || null,
    codecDelaySec:
      sampleRate && (Number(stream.initial_padding) > 0 || packetSkipSamples > 0)
        ? (Number(stream.initial_padding) || packetSkipSamples) / sampleRate
        : null,
    codecDelay: stream.codec_delay ?? null,
    firstPacket: firstPacket
      ? {
          pts: `${firstPacket.pts}`,
          dts: firstPacket.dts === undefined ? null : `${firstPacket.dts}`,
          durationTicks: firstPacket.duration === undefined ? null : `${firstPacket.duration}`,
          timestampSec: ticksToSeconds(firstPacket.pts, timeBase),
          skipSamples: packetSkipSamples,
          sideData: firstPacket.side_data_list ?? [],
        }
      : null,
    firstDecodedFrame: firstFrame
      ? {
          pts: `${firstFrame.best_effort_timestamp}`,
          timestampSec: ticksToSeconds(firstFrame.best_effort_timestamp, timeBase),
          sampleCount: firstFrame.nb_samples ?? null,
          skipSamples,
          sideData: firstFrameSideData,
        }
      : null,
    lastDecodedFrame: lastFrame
      ? {
          pts: `${lastFrame.best_effort_timestamp}`,
          timestampSec: ticksToSeconds(lastFrame.best_effort_timestamp, timeBase),
          sampleCount: lastFrame.nb_samples ?? null,
          discardPadding,
          sideData: lastFrameSideData,
        }
      : null,
    packetCount: packets.length,
    packetGaps: getPacketGaps(packets).map((gap) => ({
      ...gap,
      durationSec: timeBase
        ? Number(BigInt(gap.deltaTicks) * BigInt(timeBase.numerator)) / timeBase.denominator
        : null,
    })),
  };
}

function ffmpeg(...ffmpegArgs) {
  runOrThrow("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...ffmpegArgs]);
}

const mp4Path = path.join(outputDir, "offset-aac.mp4");
const matroskaPath = path.join(outputDir, "offset-opus.mkv");
ffmpeg(
  "-itsoffset",
  "0.5",
  "-f",
  "lavfi",
  "-i",
  "color=c=black:s=64x64:r=10:d=3",
  "-itsoffset",
  "1.25",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=997:sample_rate=48000:duration=2",
  "-map",
  "0:v:0",
  "-map",
  "1:a:0",
  "-c:v",
  "libx264",
  "-preset",
  "ultrafast",
  "-pix_fmt",
  "yuv420p",
  "-c:a",
  "aac",
  "-t",
  "4",
  "-copyts",
  "-avoid_negative_ts",
  "disabled",
  "-movflags",
  "+faststart",
  "-fflags",
  "+bitexact",
  mp4Path,
);
ffmpeg(
  "-itsoffset",
  "0.5",
  "-f",
  "lavfi",
  "-i",
  "color=c=black:s=64x64:r=10:d=3",
  "-itsoffset",
  "1.25",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=997:sample_rate=48000:duration=2",
  "-map",
  "0:v:0",
  "-map",
  "1:a:0",
  "-c:v",
  "libvpx-vp9",
  "-deadline",
  "realtime",
  "-cpu-used",
  "8",
  "-c:a",
  "libopus",
  "-t",
  "4",
  "-copyts",
  "-avoid_negative_ts",
  "disabled",
  "-fflags",
  "+bitexact",
  "-metadata",
  "creation_time=2000-01-01T00:00:00Z",
  matroskaPath,
);
ffmpeg(
  "-i",
  mp4Path,
  "-map",
  "0:a:0",
  "-vn",
  "-c:a",
  "copy",
  "-copyts",
  "-avoid_negative_ts",
  "disabled",
  "-movflags",
  "+faststart",
  "-fflags",
  "+bitexact",
  path.join(outputDir, "offset-audio-only.m4a"),
);
ffmpeg(
  "-i",
  matroskaPath,
  "-map",
  "0:a:0",
  "-vn",
  "-c:a",
  "copy",
  "-copyts",
  "-avoid_negative_ts",
  "disabled",
  "-fflags",
  "+bitexact",
  path.join(outputDir, "offset-audio-only.webm"),
);
ffmpeg(
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=997:sample_rate=44100:duration=2",
  "-c:a",
  "pcm_s16le",
  "-fflags",
  "+bitexact",
  path.join(outputDir, "sine-44100.wav"),
);
ffmpeg(
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=997:sample_rate=48000:duration=3",
  "-af",
  "aselect=not(between(t\\,1.0\\,1.5)),asetpts=PTS",
  "-c:a",
  "libopus",
  "-copyts",
  "-avoid_negative_ts",
  "disabled",
  "-f",
  "matroska",
  "-fflags",
  "+bitexact",
  "-metadata",
  "creation_time=2000-01-01T00:00:00Z",
  path.join(outputDir, "audio-gap.mka"),
);

const mp4Bytes = await readFile(mp4Path);
const truncatedBytes = mp4Bytes.subarray(0, Math.floor(mp4Bytes.length * 0.7));
await writeFile(path.join(outputDir, "offset-aac-truncated.mp4"), truncatedBytes);

const fixtureDefinitions = spec.fixtures.map((fixture) => ({
  ...fixture,
  path: path.join(outputDir, fixture.file),
}));
const fixtureResults = [];
for (const fixture of fixtureDefinitions) {
  const fileStat = await stat(fixture.path);
  if (fileStat.size > spec.limits.maxFixtureBytes) {
    throw new Error(`${fixture.file} exceeds the fixture size bound.`);
  }

  const probeResult = run("ffprobe", [
    "-v",
    "error",
    "-show_format",
    "-show_streams",
    "-show_packets",
    "-show_frames",
    "-of",
    "json",
    fixture.path,
  ]);
  const probeArtifact = `${fixture.file}.ffprobe.json`;
  const traceArtifact = `${fixture.file}.trace.log`;
  let probe = null;
  let probeError = null;
  if (probeResult.status === 0) {
    try {
      probe = JSON.parse(probeResult.stdout);
      await writeFile(path.join(outputDir, probeArtifact), `${JSON.stringify(probe, null, 2)}\n`);
    } catch (error) {
      probeError = error instanceof Error ? error.message : String(error);
    }
  } else {
    probeError = probeResult.stderr || `ffprobe exited with status ${probeResult.status}`;
  }

  const traceResult = run("ffprobe", [
    "-hide_banner",
    "-v",
    "trace",
    "-show_streams",
    "-show_format",
    "-of",
    "json",
    fixture.path,
  ]);
  const traceText = traceResult.stderr ?? "";
  await writeFile(path.join(outputDir, traceArtifact), traceText);
  const traceHighlights = traceText
    .split(/\r?\n/)
    .filter((line) => /edit list|skip sample|discard padding|codec delay|priming/i.test(line))
    .slice(0, 40);

  const bytes = await readFile(fixture.path);
  fixtureResults.push({
    id: fixture.id,
    file: fixture.file,
    kind: fixture.kind,
    referenceClock: fixture.referenceClock,
    expectedOutcome: fixture.expectedOutcome ?? "EVALUATE",
    requestedInputOffsetsSec: fixture.requestedInputOffsetsSec ?? null,
    sourceSignalDurationSec: fixture.sourceSignalDurationSec ?? null,
    durationSec: fixture.durationSec,
    sizeBytes: bytes.length,
    sha256: sha256(bytes),
    probeArtifact: probe ? probeArtifact : null,
    probeError,
    traceArtifact,
    traceHighlights,
    container: probe?.format
      ? {
          name: probe.format.format_name ?? null,
          startTimeSec:
            probe.format.start_time === undefined ? null : Number(probe.format.start_time),
          durationSec: probe.format.duration === undefined ? null : Number(probe.format.duration),
        }
      : null,
    tracks: probe ? probe.streams.map((stream) => summarizeTrack(stream, probe)) : [],
  });
}

const manifest = {
  ...spec,
  tools: {
    ffmpeg: runOrThrow("ffmpeg", ["-version"]).split(/\r?\n/, 1)[0],
    ffprobe: runOrThrow("ffprobe", ["-version"]).split(/\r?\n/, 1)[0],
  },
  fixtures: fixtureResults,
  generatedFixtureDirectory: path.basename(outputDir),
  note: "Input offsets are requested generator inputs. Ground truth is the independently probed output PTS/time-base and frame metadata, not the requested values.",
};
await writeFile(path.join(outputDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(
  JSON.stringify(
    {
      outputDir,
      fixtures: fixtureResults.map(({ id, file, sizeBytes, probeError }) => ({
        id,
        file,
        sizeBytes,
        probeError,
      })),
      manifest: path.join(outputDir, "manifest.json"),
    },
    null,
    2,
  ),
);
