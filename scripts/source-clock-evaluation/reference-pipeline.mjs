import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import {
  addRational,
  alignStreamMappings,
  compareRational,
  normalizeTimestampTicks,
  rationalInterval,
  rationalTimeBase,
  subtractRational,
} from "../../src/lib/forensic/source-clock.ts";
import { createSynchronizationEvidenceBundle } from "../../src/lib/forensic/source-clock-evidence-adapter.ts";

const MAX_PROCESS_OUTPUT_BYTES = 8 * 1024 * 1024;
const PROCESS_TIMEOUT_MS = 30_000;

function run(command, args, encoding = "utf8") {
  const result = spawnSync(command, args, {
    encoding,
    windowsHide: true,
    timeout: PROCESS_TIMEOUT_MS,
    maxBuffer: MAX_PROCESS_OUTPUT_BYTES,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : result.stderr;
    throw new Error(`${command} failed (${result.status}): ${stderr || result.stdout}`);
  }
  return result;
}

function toolVersion(command) {
  return run(command, ["-version"]).stdout.split(/\r?\n/, 1)[0];
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function serializeRational(value) {
  return value
    ? { numerator: value.numerator.toString(), denominator: value.denominator.toString() }
    : null;
}

function parseTimeBase(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value ?? "");
  if (!match) throw new Error(`Missing or invalid decoder time base: ${value}`);
  return rationalTimeBase(Number(match[1]), Number(match[2]));
}

function readFilterTimeBase(log) {
  const match = /config in time_base:\s*(\d+)\/(\d+)/.exec(log);
  if (!match) throw new Error("FFmpeg did not report a filter time base.");
  return rationalTimeBase(Number(match[1]), Number(match[2]));
}

function readAudioSampleRate(log) {
  const match = /rate:(\d+)\b/.exec(log);
  if (!match) throw new Error("FFmpeg did not report the decoded audio sample rate.");
  return Number(match[1]);
}

export function readVideoFrames(log) {
  const lines = log.split(/\r?\n/);
  const frames = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match =
      /n:\s*(\d+)\s+pts:\s*(-?\d+)\s+pts_time:[^\s]+\s+duration:\s*(-?\d+)\s+duration_time:/.exec(
        lines[index],
      );
    if (!match) continue;
    let checksum = /\bchecksum:([0-9a-f]{8})\b/i.exec(lines[index])?.[1]?.toLowerCase() ?? null;
    for (let detail = index + 1; detail < lines.length && detail <= index + 3; detail += 1) {
      if (/\bn:\s*\d+\s+pts:/.test(lines[detail])) break;
      const checksumMatch = /\bchecksum:([0-9a-f]{8})\b/i.exec(lines[detail]);
      if (checksumMatch) checksum = checksumMatch[1].toLowerCase();
    }
    frames.push({
      index: Number(match[1]),
      pts: BigInt(match[2]),
      duration: BigInt(match[3]),
      checksum,
    });
  }
  return frames;
}

export function readAudioFrames(log) {
  const lines = log.split(/\r?\n/);
  const frames = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = /\bn:\s*(\d+)\s+pts:\s*(-?\d+)\s+pts_time:/.exec(lines[index]);
    if (!match) continue;
    let sampleCount = /\bnb_samples:\s*(\d+)\b/.exec(lines[index])?.[1];
    if (sampleCount !== undefined) sampleCount = Number(sampleCount);
    for (let detail = index + 1; detail < lines.length && detail <= index + 2; detail += 1) {
      if (/\bn:\s*\d+\s+pts:/.test(lines[detail])) break;
      const samplesMatch = /\bnb_samples:\s*(\d+)\b/.exec(lines[detail]);
      if (samplesMatch) sampleCount = Number(samplesMatch[1]);
    }
    frames.push({
      index: Number(match[1]),
      pts: BigInt(match[2]),
      sampleCount,
    });
  }
  return frames;
}

export function nonZeroSampleRanges(pcm) {
  if (pcm.length % 2 !== 0) throw new Error("Decoded PCM output has an incomplete 16-bit sample.");
  const sampleCount = pcm.length / 2;
  const ranges = [];
  let start = null;
  for (let index = 0; index < sampleCount; index += 1) {
    const nonZero = pcm.readInt16LE(index * 2) !== 0;
    if (nonZero && start === null) start = index;
    if (!nonZero && start !== null) {
      ranges.push({ start, endExclusive: index });
      start = null;
    }
  }
  if (start !== null) ranges.push({ start, endExclusive: sampleCount });
  return ranges;
}

function withinRationalTolerance(actual, expected, tolerance) {
  const difference = subtractRational(actual, expected);
  const absoluteDifference = {
    numerator: difference.numerator < 0n ? -difference.numerator : difference.numerator,
    denominator: difference.denominator,
  };
  return compareRational(absoluteDifference, tolerance) <= 0;
}

function packetTimestampDiscrepancies(packets) {
  const timed = packets
    .filter((packet) => packet.pts !== undefined && packet.duration !== undefined)
    .map((packet) => ({ pts: BigInt(packet.pts), duration: BigInt(packet.duration) }));
  return timed.slice(1).map((current, index) => ({
    deltaTicks: current.pts - (timed[index].pts + timed[index].duration),
  }));
}

function recordsForStream(probe, streamIndex, type) {
  return (probe.packets_and_frames ?? []).filter(
    (record) => record.stream_index === streamIndex && record.type === type,
  );
}

function sourceMapping({
  analysisRunId,
  sourceMediaSha256,
  stream,
  timelineId,
  timeBase,
  coverageStart,
  coverageEnd,
  uncertainty,
  mappingStatus,
  codec,
  decoderProvenance,
  coverageComplete,
}) {
  const coverage =
    coverageStart && coverageEnd ? rationalInterval(coverageStart, coverageEnd) : null;
  return {
    analysisRunId,
    sourceMediaSha256,
    stream,
    timelineId,
    origin: "CONTAINER_PRESENTATION",
    mappingStatus,
    mappingMethod:
      "FFmpeg copy-timestamp decode cross-checked against FFprobe stream and frame PTS.",
    mappingVersion: "meetshield-controlled-reference-v1",
    timeBase,
    coverage,
    gaps: [],
    discontinuities: [],
    uncertainty,
    coverageComplete,
    verifiedCommonOriginId: `matroska-presentation:${sourceMediaSha256}`,
    decoderProvenance,
    container: "matroska",
    codec,
    codecBoundaryTreatment: "VERIFIED",
    primingSamples: 0n,
    preSkipSamples: 0n,
    finalDiscardSamples: 0n,
    editListVerified: true,
    gapHandlingVerified: true,
  };
}

function resultSignature(run) {
  return JSON.stringify({
    sourceMediaSha256: run.sourceMediaSha256,
    streams: run.streams,
    decodedVideo: run.decodedVideo,
    decodedAudio: run.decodedAudio,
    alignment: run.alignment,
    evidenceBundle: run.evidenceBundle,
    checks: run.checks.map(({ id, status }) => ({ id, status })),
  });
}

function evaluateObservation({
  manifest,
  probe,
  decodedVideo,
  videoTimeBase,
  decodedAudio,
  audioLog,
  audioTimeBase,
  pcm,
  sourceHash,
  decoderProvenance,
  toolVersionsMatch,
}) {
  const checks = [];
  const check = (id, passed, detail) =>
    checks.push({ id, status: passed ? "PASS" : "FAIL", detail });

  const videoStream = probe.streams.find((stream) => stream.codec_type === "video");
  const audioStream = probe.streams.find((stream) => stream.codec_type === "audio");
  const videoPackets = videoStream ? recordsForStream(probe, videoStream.index, "packet") : [];
  const audioPackets = audioStream ? recordsForStream(probe, audioStream.index, "packet") : [];
  const videoFrames = videoStream ? recordsForStream(probe, videoStream.index, "frame") : [];
  const audioProbeFrames = audioStream ? recordsForStream(probe, audioStream.index, "frame") : [];
  const videoStreamTimeBase = videoStream ? parseTimeBase(videoStream.time_base) : null;
  const audioStreamTimeBase = audioStream ? parseTimeBase(audioStream.time_base) : null;
  const videoStart =
    videoStream && videoStream.start_pts !== undefined
      ? normalizeTimestampTicks(BigInt(videoStream.start_pts), videoStreamTimeBase)
      : null;
  const audioStart =
    audioStream && audioStream.start_pts !== undefined
      ? normalizeTimestampTicks(BigInt(audioStream.start_pts), audioStreamTimeBase)
      : null;

  check(
    "single expected streams",
    probe.streams.length === 2 && videoStream?.index === 0 && audioStream?.index === 1,
    "Expected exactly video stream 0 and audio stream 1.",
  );
  check(
    "reference tool versions",
    toolVersionsMatch,
    "Evaluation tool versions must match the generated fixture manifest.",
  );
  check(
    "fixture and decoder resource bounds",
    Number.isFinite(manifest.fixture.durationSec) &&
      manifest.fixture.durationSec <= manifest.bounds.maxDurationSec &&
      videoPackets.length <= manifest.bounds.maxPacketsPerStream &&
      audioPackets.length <= manifest.bounds.maxPacketsPerStream &&
      decodedVideo.length <= manifest.bounds.maxDecodedVideoFrames &&
      decodedAudio.reduce((sum, frame) => sum + (frame.sampleCount ?? 0), 0) <=
        manifest.bounds.maxDecodedAudioSamples,
    "Fixture duration, packet indexes, retained video metadata, and decoded PCM remain within declared limits.",
  );
  check(
    "saved FFprobe reference",
    sha256(Buffer.from(`${JSON.stringify(probe, null, 2)}\n`)) ===
      manifest.fixture.probeArtifactSha256,
    "Fresh FFprobe stream/packet/frame output must match the hashed fixture reference manifest.",
  );
  check(
    "container",
    probe.format?.format_name?.split(",").includes("matroska") === true,
    `Observed container: ${probe.format?.format_name ?? "missing"}.`,
  );
  check(
    "common container origin",
    Number(probe.format?.start_time) === 0,
    `Observed container start: ${probe.format?.start_time ?? "missing"}.`,
  );
  check(
    "codec identity",
    videoStream?.codec_name === "h264" && audioStream?.codec_name === "pcm_s16le",
    `Observed video/audio codecs: ${videoStream?.codec_name ?? "missing"}/${audioStream?.codec_name ?? "missing"}.`,
  );
  check(
    "stream identity and time bases",
    videoStreamTimeBase?.denominator === 1000 &&
      audioStreamTimeBase?.denominator === 1000 &&
      videoStream?.time_base === "1/1000" &&
      audioStream?.time_base === "1/1000",
    "Expected FFprobe stream identities with exact 1/1000 presentation time bases.",
  );
  check(
    "actual muxed starts",
    videoStart &&
      audioStart &&
      compareRational(videoStart, { numerator: 0n, denominator: 1n }) === 0 &&
      compareRational(audioStart, { numerator: 3n, denominator: 4n }) === 0,
    "Actual FFprobe stream PTS must confirm video 0 s and audio 0.75 s; requested offsets are not used as ground truth.",
  );
  check(
    "decoder time bases",
    videoTimeBase.denominator === 1000 && audioTimeBase.denominator === 48000,
    "Decoded video must retain the stream tick and decoded audio must expose a 1/48000 sample clock.",
  );
  check(
    "codec boundaries",
    videoStream?.has_b_frames === 0 &&
      Number(audioStream?.initial_padding ?? 0) === 0 &&
      audioStream?.codec_name === "pcm_s16le" &&
      !audioPackets.some((packet) =>
        (packet.side_data_list ?? []).some(
          (sideData) =>
            Number(sideData.skip_samples ?? 0) > 0 || Number(sideData.discard_padding ?? 0) > 0,
        ),
      ),
    "Expected non-reordered H.264 and PCM with no priming, pre-skip, or final discard.",
  );
  const decodedAudioSampleRate = readAudioSampleRate(audioLog);
  check(
    "audio sample clock",
    decodedAudioSampleRate === Number(audioStream?.sample_rate) && decodedAudioSampleRate === 48000,
    `FFprobe sample rate ${audioStream?.sample_rate ?? "missing"} Hz; FFmpeg decoded ${decodedAudioSampleRate} Hz.`,
  );

  const videoPtsMatch =
    decodedVideo.length === videoFrames.length &&
    decodedVideo.every(
      (frame, index) =>
        videoFrames[index]?.best_effort_timestamp !== undefined &&
        frame.pts === BigInt(videoFrames[index].best_effort_timestamp),
    );
  check(
    "decoded video PTS cross-check",
    videoPtsMatch &&
      decodedVideo.length === 20 &&
      decodedVideo.every((frame) => frame.checksum !== null),
    `Decoded ${decodedVideo.length} video frame landmarks and compared them with FFprobe.`,
  );
  check(
    "video frame landmarks",
    decodedVideo.length === 20 && new Set(decodedVideo.map((frame) => frame.checksum)).size === 20,
    "All 20 deterministic decoded video frame checksums must be distinct.",
  );

  const videoMonotonicAndContiguous =
    decodedVideo.length > 0 &&
    decodedVideo.every(
      (frame, index) =>
        index === 0 || frame.pts === decodedVideo[index - 1].pts + decodedVideo[index - 1].duration,
    );
  check(
    "video coverage and gaps",
    videoMonotonicAndContiguous &&
      decodedVideo[0]?.pts === 0n &&
      decodedVideo.at(-1)?.pts + decodedVideo.at(-1)?.duration === 2000n,
    "Decoded video PTS must cover 0-2 s contiguously with no frame gaps.",
  );

  const audioFrameCountsValid =
    decodedAudio.length > 0 &&
    decodedAudio.every((frame) => Number.isSafeInteger(frame.sampleCount) && frame.sampleCount > 0);
  const audioContiguous =
    audioFrameCountsValid &&
    decodedAudio.every(
      (frame, index) =>
        index === 0 ||
        frame.pts === decodedAudio[index - 1].pts + BigInt(decodedAudio[index - 1].sampleCount),
    );
  const decodedSampleCount = decodedAudio.reduce((sum, frame) => sum + (frame.sampleCount ?? 0), 0);
  const audioFrameReferencesMatch =
    decodedAudio.length === audioProbeFrames.length &&
    decodedAudio.every((frame, index) => {
      const referenceFrame = audioProbeFrames[index];
      if (
        referenceFrame?.best_effort_timestamp === undefined ||
        Number(referenceFrame.nb_samples) !== frame.sampleCount
      ) {
        return false;
      }
      const referenceTime = normalizeTimestampTicks(
        BigInt(referenceFrame.best_effort_timestamp),
        audioStreamTimeBase,
      );
      const decodedTime = normalizeTimestampTicks(frame.pts, audioTimeBase);
      return withinRationalTolerance(
        decodedTime,
        referenceTime,
        normalizeTimestampTicks(1, audioStreamTimeBase),
      );
    });
  check(
    "decoded audio sample mapping",
    audioContiguous &&
      decodedAudio[0]?.pts === 36000n &&
      decodedSampleCount === 48000 &&
      pcm.length === decodedSampleCount * 2,
    `Decoded ${decodedSampleCount} contiguous PCM samples; raw PCM bytes ${pcm.length}.`,
  );
  check(
    "decoded audio PTS cross-check",
    audioFrameReferencesMatch,
    "Decoded audio sample-frame PTS and sample counts agree with FFprobe within one 1/1000 stream tick.",
  );
  const audioPacketDiscrepancies = packetTimestampDiscrepancies(audioPackets);
  const maxPacketDeltaTicks = audioPacketDiscrepancies.reduce(
    (max, entry) =>
      entry.deltaTicks < 0n
        ? -entry.deltaTicks > max
          ? -entry.deltaTicks
          : max
        : entry.deltaTicks > max
          ? entry.deltaTicks
          : max,
    0n,
  );
  check(
    "packet timing quantization",
    maxPacketDeltaTicks <= 1n && audioContiguous,
    `Maximum FFprobe packet end discrepancy is ${maxPacketDeltaTicks} stream tick(s); decoded sample PTS are contiguous.`,
  );
  check(
    "audio frame reference",
    audioProbeFrames.length > 0 &&
      audioPackets.length <= 1000 &&
      decodedAudio.reduce((sum, frame) => sum + (frame.sampleCount ?? 0), 0) <= 1_000_000,
    "Audio packet/frame references and decoded sample count are bounded and available.",
  );

  const observedLandmarks = nonZeroSampleRanges(pcm);
  const expectedLandmarks = manifest.referenceExpectations.audioNonZeroSampleRanges;
  check(
    "audio signal landmarks",
    JSON.stringify(observedLandmarks) === JSON.stringify(expectedLandmarks),
    `Observed decoded non-zero ranges: ${JSON.stringify(observedLandmarks)}.`,
  );

  const videoCoverageStart = decodedVideo.length
    ? normalizeTimestampTicks(decodedVideo[0].pts, videoTimeBase)
    : null;
  const lastVideoFrame = decodedVideo.at(-1);
  const videoCoverageEnd = lastVideoFrame
    ? normalizeTimestampTicks(lastVideoFrame.pts + lastVideoFrame.duration, videoTimeBase)
    : null;
  const audioCoverageStart = decodedAudio.length
    ? normalizeTimestampTicks(decodedAudio[0].pts, audioTimeBase)
    : null;
  const lastAudioFrame = decodedAudio.at(-1);
  const audioCoverageEnd = lastAudioFrame
    ? normalizeTimestampTicks(
        lastAudioFrame.pts + BigInt(lastAudioFrame.sampleCount ?? 0),
        audioTimeBase,
      )
    : null;

  const checksPassed = checks.every((entry) => entry.status === "PASS");
  const audioMapping = sourceMapping({
    analysisRunId: "controlled-reference-run",
    sourceMediaSha256: sourceHash,
    stream: "AUDIO",
    timelineId: `${sourceHash}:audio:${audioStream?.index ?? "missing"}`,
    timeBase: audioTimeBase,
    coverageStart: audioCoverageStart,
    coverageEnd: audioCoverageEnd,
    uncertainty: audioTimeBase
      ? addRational(
          normalizeTimestampTicks(1, audioStreamTimeBase),
          normalizeTimestampTicks(1, audioTimeBase),
        )
      : null,
    mappingStatus: checksPassed ? "VERIFIED" : "INCOMPLETE",
    codec: audioStream?.codec_name ?? "unknown",
    decoderProvenance,
    coverageComplete: checksPassed && audioContiguous,
  });
  const videoMapping = sourceMapping({
    analysisRunId: "controlled-reference-run",
    sourceMediaSha256: sourceHash,
    stream: "VIDEO",
    timelineId: `${sourceHash}:video:${videoStream?.index ?? "missing"}`,
    timeBase: videoTimeBase,
    coverageStart: videoCoverageStart,
    coverageEnd: videoCoverageEnd,
    uncertainty: videoStreamTimeBase ? normalizeTimestampTicks(1, videoStreamTimeBase) : null,
    mappingStatus: checksPassed ? "VERIFIED" : "INCOMPLETE",
    codec: videoStream?.codec_name ?? "unknown",
    decoderProvenance,
    coverageComplete: checksPassed && videoMonotonicAndContiguous,
  });
  const alignment = alignStreamMappings({
    analysisRunId: "controlled-reference-run",
    sourceMediaSha256: sourceHash,
    audio: audioMapping,
    video: videoMapping,
    decoderSupported: checksPassed,
  });
  const expectedOffset = { numerator: -3n, denominator: 4n };
  const expectedOverlapStart = { numerator: 3n, denominator: 4n };
  const expectedOverlapEnd = { numerator: 7n, denominator: 4n };
  const expectedUncertainty = { numerator: 97n, denominator: 48000n };
  const alignmentMatchesReference =
    alignment.outcome === "AVAILABLE" &&
    alignment.offset !== null &&
    compareRational(alignment.offset, expectedOffset) === 0 &&
    alignment.overlap !== null &&
    compareRational(alignment.overlap.start, expectedOverlapStart) === 0 &&
    compareRational(alignment.overlap.end, expectedOverlapEnd) === 0 &&
    alignment.uncertainty !== null &&
    compareRational(alignment.uncertainty, expectedUncertainty) === 0;
  const evidenceBundle = createSynchronizationEvidenceBundle(alignment);
  const synchronizationEvidence = evidenceBundle.evidence[0];
  const evidenceMatchesAlignment =
    synchronizationEvidence?.branch === "AUDIO_VIDEO_SYNCHRONIZATION" &&
    synchronizationEvidence.status === "AVAILABLE" &&
    synchronizationEvidence.measurement.value === -0.75 &&
    evidenceBundle.ruleTraces[0]?.outcome === "SATISFIED";
  checks.push({
    id: "alignment against independently probed reference",
    status: alignmentMatchesReference ? "PASS" : "FAIL",
    detail:
      "The shared rational eligibility service must match video-minus-audio offset -3/4 s, overlap [3/4, 7/4] s, and uncertainty 97/48000 s.",
  });
  checks.push({
    id: "versioned synchronization evidence",
    status: evidenceMatchesAlignment ? "PASS" : "FAIL",
    detail:
      "The existing Evidence Contract adapter must serialize the verified alignment and a satisfied rule trace.",
  });

  return {
    sourceMediaSha256: sourceHash,
    streams: {
      video: {
        index: videoStream?.index ?? null,
        codec: videoStream?.codec_name ?? null,
        streamTimeBase: videoStream?.time_base ?? null,
        actualStart: serializeRational(videoStart),
        packetCount: videoPackets.length,
      },
      audio: {
        index: audioStream?.index ?? null,
        codec: audioStream?.codec_name ?? null,
        streamTimeBase: audioStream?.time_base ?? null,
        decodedSampleTimeBase: `${audioTimeBase.numerator}/${audioTimeBase.denominator}`,
        actualStart: serializeRational(audioStart),
        packetCount: audioPackets.length,
      },
    },
    decodedVideo: {
      timeBase: `${videoTimeBase.numerator}/${videoTimeBase.denominator}`,
      frames: decodedVideo.map((frame) => ({
        index: frame.index,
        pts: frame.pts.toString(),
        duration: frame.duration.toString(),
        checksum: frame.checksum,
      })),
      coverage:
        videoCoverageStart && videoCoverageEnd
          ? {
              start: serializeRational(videoCoverageStart),
              end: serializeRational(videoCoverageEnd),
            }
          : null,
    },
    decodedAudio: {
      timeBase: `${audioTimeBase.numerator}/${audioTimeBase.denominator}`,
      frameCount: decodedAudio.length,
      sampleCount: decodedSampleCount,
      pcmBytes: pcm.length,
      pcmSha256: sha256(pcm),
      nonZeroSampleRanges: observedLandmarks,
      sourceClockLandmarks: observedLandmarks.map((range) => ({
        start: serializeRational(
          addRational(audioCoverageStart, normalizeTimestampTicks(range.start, audioTimeBase)),
        ),
        end: serializeRational(
          addRational(
            audioCoverageStart,
            normalizeTimestampTicks(range.endExclusive, audioTimeBase),
          ),
        ),
      })),
      ffprobePacketTimestampMaxDeltaTicks: maxPacketDeltaTicks.toString(),
      ffprobePacketTimestampNonzeroDeltaCount: audioPacketDiscrepancies.filter(
        (entry) => entry.deltaTicks !== 0n,
      ).length,
      coverage:
        audioCoverageStart && audioCoverageEnd
          ? {
              start: serializeRational(audioCoverageStart),
              end: serializeRational(audioCoverageEnd),
            }
          : null,
    },
    alignment: {
      outcome: alignment.outcome,
      reason: alignment.reason,
      commonOrigin: alignment.commonOrigin,
      commonOriginId: alignment.commonOriginId,
      offsetVideoMinusAudio: serializeRational(alignment.offset),
      overlap: alignment.overlap
        ? {
            start: serializeRational(alignment.overlap.start),
            end: serializeRational(alignment.overlap.end),
          }
        : null,
      uncertainty: serializeRational(alignment.uncertainty),
    },
    evidenceBundle,
    checks,
  };
}

export function createReferenceMapping({
  analysisRunId,
  sourceMediaSha256,
  stream,
  timelineId,
  timeBase,
  coverageStart,
  coverageEnd,
  uncertainty,
  mappingStatus = "VERIFIED",
  coverageComplete = true,
  gaps = [],
  origin = "CONTAINER_PRESENTATION",
  commonOriginId = `matroska-presentation:${sourceMediaSha256}`,
}) {
  return {
    analysisRunId,
    sourceMediaSha256,
    stream,
    timelineId,
    origin,
    mappingStatus,
    mappingMethod: "Controlled reference fixture with FFprobe/FFmpeg timestamp cross-check.",
    mappingVersion: "meetshield-controlled-reference-v1",
    timeBase,
    coverage: rationalInterval(coverageStart, coverageEnd),
    gaps,
    discontinuities: [],
    uncertainty,
    coverageComplete,
    verifiedCommonOriginId: commonOriginId,
    decoderProvenance: "FFmpeg/FFprobe controlled reference evaluator",
    container: "matroska",
    codec: stream === "AUDIO" ? "pcm_s16le" : "h264",
    codecBoundaryTreatment: "VERIFIED",
    primingSamples: 0n,
    preSkipSamples: 0n,
    finalDiscardSamples: 0n,
    editListVerified: true,
    gapHandlingVerified: true,
  };
}

export function evaluateReferenceMappings(input) {
  return alignStreamMappings(input);
}

export async function evaluateReferenceFixture(fixtureDirectory) {
  const startedAt = performance.now();
  const manifestPath = path.join(fixtureDirectory, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.schemaVersion !== "meetshield-controlled-reference-fixture-v1") {
    throw new Error("Unsupported controlled reference fixture manifest.");
  }
  const fixtureName = manifest.fixture?.file;
  if (typeof fixtureName !== "string" || path.basename(fixtureName) !== fixtureName) {
    throw new Error("Fixture manifest contains an invalid media filename.");
  }
  const fixturePath = path.join(fixtureDirectory, fixtureName);
  const fixtureStat = await stat(fixturePath);
  if (fixtureStat.size > manifest.bounds.maxFixtureBytes) {
    throw new Error("Fixture exceeds its declared media size limit.");
  }
  if (
    !Number.isFinite(manifest.fixture.durationSec) ||
    manifest.fixture.durationSec > manifest.bounds.maxDurationSec
  ) {
    throw new Error("Fixture exceeds its declared duration limit or has no measured duration.");
  }
  const fixtureBytes = await readFile(fixturePath);
  const sourceHash = sha256(fixtureBytes);
  if (sourceHash !== manifest.fixture.sha256) {
    throw new Error("Fixture SHA-256 does not match the generated manifest.");
  }
  const probeArtifactName = manifest.fixture.probeArtifact;
  if (
    typeof probeArtifactName !== "string" ||
    path.basename(probeArtifactName) !== probeArtifactName
  ) {
    throw new Error("Fixture manifest contains an invalid FFprobe artifact filename.");
  }
  const probeArtifactBytes = await readFile(path.join(fixtureDirectory, probeArtifactName));
  if (sha256(probeArtifactBytes) !== manifest.fixture.probeArtifactSha256) {
    throw new Error("Saved FFprobe artifact SHA-256 does not match the generated manifest.");
  }
  const actualTools = {
    ffmpeg: toolVersion("ffmpeg"),
    ffprobe: toolVersion("ffprobe"),
  };
  const toolVersionsMatch =
    actualTools.ffmpeg === manifest.tools.ffmpeg && actualTools.ffprobe === manifest.tools.ffprobe;

  const runs = [];
  for (let runIndex = 0; runIndex < 2; runIndex += 1) {
    const runStartedAt = performance.now();
    const probe = JSON.parse(
      run("ffprobe", [
        "-v",
        "error",
        "-show_format",
        "-show_streams",
        "-show_packets",
        "-show_frames",
        "-of",
        "json",
        fixturePath,
      ]).stdout,
    );
    if (probe.format) probe.format.filename = fixtureName;
    const videoLog = run("ffmpeg", [
      "-hide_banner",
      "-nostats",
      "-copyts",
      "-i",
      fixturePath,
      "-map",
      "0:v:0",
      "-vf",
      "showinfo",
      "-fps_mode",
      "passthrough",
      "-f",
      "null",
      "-",
    ]).stderr;
    const audioLog = run("ffmpeg", [
      "-hide_banner",
      "-nostats",
      "-copyts",
      "-i",
      fixturePath,
      "-map",
      "0:a:0",
      "-af",
      "asettb=expr=1/48000,ashowinfo",
      "-f",
      "null",
      "-",
    ]).stderr;
    const rawAudioResult = run(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-copyts",
        "-i",
        fixturePath,
        "-map",
        "0:a:0",
        "-f",
        "s16le",
        "-acodec",
        "pcm_s16le",
        "-",
      ],
      null,
    );
    const decodedVideo = readVideoFrames(videoLog);
    const decodedAudio = readAudioFrames(audioLog);
    const decoderProvenance = manifest.tools.ffmpeg;
    const observation = evaluateObservation({
      manifest,
      probe,
      decodedVideo,
      videoTimeBase: readFilterTimeBase(videoLog),
      decodedAudio,
      audioLog,
      audioTimeBase: rationalTimeBase(1, readAudioSampleRate(audioLog)),
      pcm: rawAudioResult.stdout,
      sourceHash,
      decoderProvenance: actualTools.ffmpeg,
      toolVersionsMatch,
    });
    observation.runIndex = runIndex + 1;
    observation.elapsedMs = Math.round((performance.now() - runStartedAt) * 1000) / 1000;
    runs.push(observation);
  }

  const repeatabilityPassed = resultSignature(runs[0]) === resultSignature(runs[1]);
  const verified =
    repeatabilityPassed &&
    runs.every(
      (runResult) =>
        runResult.alignment.outcome === "AVAILABLE" &&
        runResult.checks.every((entry) => entry.status === "PASS"),
    );
  const result = {
    schemaVersion: "meetshield-controlled-reference-evaluation-v1",
    scope: "OFFLINE_SYNTHETIC_REFERENCE_ONLY",
    tools: actualTools,
    fixture: {
      file: fixtureName,
      sha256: sourceHash,
      sizeBytes: fixtureBytes.length,
      requestedGeneratorOffsetsSec: manifest.generator.requestedOffsetsSec,
      actualContainerStartSec: manifest.fixture.containerStartTimeSec,
      actualMuxedStreamStarts: runs[0].streams,
    },
    fixtureReferenceManifest: manifest,
    runs,
    repeatability: {
      status: repeatabilityPassed ? "PASS" : "FAIL",
      evaluations: runs.length,
      compared:
        "source hash, stream identities, decoded PTS, frame checksums, PCM hash, landmarks, alignment, and check outcomes",
    },
    capability: {
      status: verified ? "IMPLEMENTED_AND_VERIFIED" : "UNSUPPORTED_OR_UNVERIFIED",
      testedPath: "Matroska / H.264 (no B-frames) + PCM S16LE",
      implementation: "FFmpeg/FFprobe local command-line reference evaluator",
      commonOriginMethod:
        "Matroska presentation timestamps preserved with FFmpeg -copyts and cross-checked against FFprobe PTS.",
      browserRuntime: null,
      productionBrowserEligible: false,
      supportedClaim: verified
        ? "A synthetic 2-second H.264 / 48 kHz mono PCM fixture maps to a common Matroska presentation timeline in this FFmpeg reference evaluator."
        : "The controlled fixture did not pass all reference timeline checks.",
      limitations: [
        "This is not a production browser decoder or a real-world media support claim.",
        "Only a short synthetic Matroska fixture with one H.264 and one PCM stream was tested.",
        "AAC/MP4 edit lists, Opus pre-skip, general gaps, trimming, variable frame rate, truncation, and cross-browser decoding are not verified by this path.",
        "The production browser engine still has no source-PTS-to-decoded-audio mapping.",
      ],
    },
    performance: {
      measuredRunTimesMs: runs.map((runResult) => runResult.elapsedMs),
      decodedPcmBytesRetainedPerRun: runs.map((runResult) => runResult.decodedAudio.pcmBytes),
      retainedVideoFrames: 0,
      peakProcessMemoryBytes: null,
      peakMemoryNote: "Not measured; FFmpeg child-process peak RSS was not instrumented.",
      browserWorkerBehavior:
        "Not applicable; this is a local reference CLI, not application processing.",
      cancellation:
        "Subprocesses have a 30-second timeout; application worker cancellation is not exercised.",
      productionBundleImpactBytes: 0,
    },
  };
  return result;
}

const args = process.argv.slice(2);
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fixtureIndex = args.indexOf("--fixtures");
  if (fixtureIndex < 0 || !args[fixtureIndex + 1]) {
    throw new Error(
      "Usage: node --experimental-strip-types scripts/source-clock-evaluation/reference-pipeline.mjs --fixtures <generated-fixture-directory> [--out <json-file>]",
    );
  }
  const result = await evaluateReferenceFixture(path.resolve(args[fixtureIndex + 1]));
  const outputIndex = args.indexOf("--out");
  const serialized = `${JSON.stringify(result, null, 2)}\n`;
  if (outputIndex >= 0) {
    if (!args[outputIndex + 1]) throw new Error("Missing value after --out.");
    await writeFile(path.resolve(args[outputIndex + 1]), serialized);
  }
  console.log(serialized);
}
