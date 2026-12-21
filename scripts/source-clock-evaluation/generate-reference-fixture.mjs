import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_VERSION = "1.0.0";
const FIXTURE_FILE = "controlled-h264-pcm-offset.mkv";
const MAX_FIXTURE_BYTES = 5 * 1024 * 1024;
const MAX_DURATION_SEC = 5;
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} failed (${result.status}): ${result.stderr || result.stdout}`);
  }
  return result;
}

function versionOf(command) {
  return run(command, ["-version"]).stdout.split(/\r?\n/, 1)[0];
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function rationalTimeBase(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value ?? "");
  if (!match) throw new Error(`Invalid stream time base: ${value}`);
  return { numerator: Number(match[1]), denominator: Number(match[2]) };
}

function packetReference(packet) {
  return {
    pts: packet.pts === undefined ? null : `${packet.pts}`,
    dts: packet.dts === undefined ? null : `${packet.dts}`,
    duration: packet.duration === undefined ? null : `${packet.duration}`,
    flags: packet.flags ?? null,
    sideData: packet.side_data_list ?? [],
  };
}

function frameReference(frame) {
  return {
    presentationTimestamp:
      frame.best_effort_timestamp === undefined ? null : `${frame.best_effort_timestamp}`,
    packetDuration: frame.pkt_duration === undefined ? null : `${frame.pkt_duration}`,
    sampleCount: frame.nb_samples ?? null,
    sideData: frame.side_data_list ?? [],
  };
}

const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
if (outIndex < 0 || !args[outIndex + 1]) {
  throw new Error(
    "Usage: node scripts/source-clock-evaluation/generate-reference-fixture.mjs --out <new-empty-directory>",
  );
}

const outputDirectory = path.resolve(args[outIndex + 1]);
await mkdir(outputDirectory, { recursive: true });
if ((await readdir(outputDirectory)).length > 0) {
  throw new Error("Output directory must be empty; existing files will not be overwritten.");
}

const fixturePath = path.join(outputDirectory, FIXTURE_FILE);
const generationArgs = [
  "-hide_banner",
  "-loglevel",
  "error",
  "-y",
  "-f",
  "lavfi",
  "-i",
  "testsrc2=size=64x64:rate=10:duration=2",
  "-itsoffset",
  "0.75",
  "-f",
  "lavfi",
  "-i",
  "aevalsrc=if(lt(mod(t\\,0.5)\\,0.02)\\,0.8\\,0):s=48000:d=1",
  "-map",
  "0:v:0",
  "-map",
  "1:a:0",
  "-c:v",
  "libx264",
  "-preset",
  "ultrafast",
  "-tune",
  "zerolatency",
  "-bf",
  "0",
  "-pix_fmt",
  "yuv420p",
  "-c:a",
  "pcm_s16le",
  "-copyts",
  "-avoid_negative_ts",
  "disabled",
  "-fflags",
  "+bitexact",
  "-metadata",
  "creation_time=2000-01-01T00:00:00Z",
  fixturePath,
];

run("ffmpeg", generationArgs);
const fixtureStat = await stat(fixturePath);
if (fixtureStat.size > MAX_FIXTURE_BYTES) {
  throw new Error(`Generated fixture exceeds ${MAX_FIXTURE_BYTES} bytes.`);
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
  fixturePath,
]);
const probe = JSON.parse(probeResult.stdout);
if (probe.format) probe.format.filename = FIXTURE_FILE;
const probeArtifact = `${FIXTURE_FILE}.ffprobe.json`;
const probeBytes = Buffer.from(`${JSON.stringify(probe, null, 2)}\n`);
await writeFile(path.join(outputDirectory, probeArtifact), probeBytes);

const records = probe.packets_and_frames ?? [];
const streams = probe.streams.map((stream) => {
  const packets = records
    .filter((record) => record.type === "packet" && record.stream_index === stream.index)
    .map(packetReference);
  const frames = records
    .filter((record) => record.type === "frame" && record.stream_index === stream.index)
    .map(frameReference);
  return {
    id: `${stream.codec_type}-${stream.index}`,
    index: stream.index,
    type: stream.codec_type,
    codec: stream.codec_name,
    timeBase: rationalTimeBase(stream.time_base),
    startPts: stream.start_pts === undefined ? null : `${stream.start_pts}`,
    startTimeSec: stream.start_time === undefined ? null : Number(stream.start_time),
    durationTicks: stream.duration_ts === undefined ? null : `${stream.duration_ts}`,
    durationSec: stream.duration === undefined ? null : Number(stream.duration),
    sampleRateHz: stream.sample_rate === undefined ? null : Number(stream.sample_rate),
    channelCount: stream.channels ?? null,
    initialPaddingSamples: stream.initial_padding ?? null,
    hasBFrames: stream.has_b_frames ?? null,
    packets,
    frames,
  };
});

const bytes = await readFile(fixturePath);
const manifest = {
  schemaVersion: "meetshield-controlled-reference-fixture-v1",
  generator: {
    name: "MeetShield controlled source-clock reference fixture",
    version: SCRIPT_VERSION,
    ffmpegArguments: generationArgs.filter((value) => value !== fixturePath),
    requestedOffsetsSec: {
      video: { numerator: 0, denominator: 1 },
      audio: { numerator: 3, denominator: 4 },
    },
    sourceDurationsSec: { video: 2, audio: 1 },
    note: "Requested generator offsets are not ground truth; actual output PTS below are independently probed.",
  },
  tools: {
    ffmpeg: versionOf("ffmpeg"),
    ffprobe: versionOf("ffprobe"),
  },
  bounds: {
    maxFixtureBytes: MAX_FIXTURE_BYTES,
    maxDurationSec: MAX_DURATION_SEC,
    maxPacketsPerStream: 1000,
    maxDecodedAudioSamples: 1_000_000,
    maxDecodedVideoFrames: 100,
  },
  fixture: {
    file: FIXTURE_FILE,
    sha256: sha256(bytes),
    sizeBytes: bytes.length,
    container: probe.format?.format_name ?? null,
    containerStartTimeSec:
      probe.format?.start_time === undefined ? null : Number(probe.format.start_time),
    durationSec: probe.format?.duration === undefined ? null : Number(probe.format.duration),
    probeArtifact,
    probeArtifactSha256: sha256(probeBytes),
    streams,
  },
  referenceExpectations: {
    commonOrigin: "Matroska container presentation timeline",
    videoStartSec: 0,
    audioStartSec: 0.75,
    videoFrameCount: 20,
    videoCoverageEndSec: 2,
    audioSampleRateHz: 48000,
    audioDecodedSampleCount: 48000,
    audioCoverageEndSec: 1.75,
    audioNonZeroSampleRanges: [
      { start: 0, endExclusive: 960 },
      { start: 24000, endExclusive: 24960 },
    ],
    expectedOverlapSec: { start: 0.75, end: 1.75 },
    expectedVideoMinusAudioStartSec: -0.75,
  },
  boundaryExpectations: {
    videoCodec: "h264",
    audioCodec: "pcm_s16le",
    videoReordering: false,
    audioPrimingSamples: 0,
    audioPreSkipSamples: 0,
    audioFinalDiscardSamples: 0,
    editList: "not applicable to this Matroska fixture",
    expectedGaps: [],
  },
  landmarkMethod: {
    audio: "Exact non-zero runs in decoded mono PCM; values are measured after decoding.",
    video: "FFmpeg showinfo frame checksums at deterministic decoded presentation timestamps.",
  },
};

if (manifest.fixture.durationSec === null || manifest.fixture.durationSec > MAX_DURATION_SEC) {
  throw new Error("FFprobe did not confirm the fixture is within its declared duration bound.");
}
await writeFile(
  path.join(outputDirectory, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

console.log(
  JSON.stringify(
    {
      outputDirectory,
      fixture: {
        file: manifest.fixture.file,
        sha256: manifest.fixture.sha256,
        sizeBytes: manifest.fixture.sizeBytes,
        container: manifest.fixture.container,
      },
      actualStreamStarts: streams.map(({ id, startPts, startTimeSec, timeBase }) => ({
        id,
        startPts,
        startTimeSec,
        timeBase,
      })),
      manifest: path.join(outputDirectory, "manifest.json"),
    },
    null,
    2,
  ),
);
