import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateReferenceMappings,
  createReferenceMapping,
  nonZeroSampleRanges,
  readAudioFrames,
  readVideoFrames,
} from "./reference-pipeline.mjs";
import { createSynchronizationEvidenceBundle } from "../../src/lib/forensic/source-clock-evidence-adapter.ts";
import { normalizeTimestampTicks, rationalTimeBase } from "../../src/lib/forensic/source-clock.ts";

function mappings({
  hash = "a".repeat(64),
  audioStart = 36000,
  videoStart = 0,
  audioEnd = 84000,
  videoEnd = 2000,
  audioGaps = [],
  audioStatus = "VERIFIED",
  commonOriginId,
} = {}) {
  const analysisRunId = "fixture-test-run";
  const audioTimeBase = rationalTimeBase(1, 48000);
  const videoTimeBase = rationalTimeBase(1, 1000);
  return {
    audio: createReferenceMapping({
      analysisRunId,
      sourceMediaSha256: hash,
      stream: "AUDIO",
      timelineId: "audio-stream-1",
      timeBase: audioTimeBase,
      coverageStart: normalizeTimestampTicks(audioStart, audioTimeBase),
      coverageEnd: normalizeTimestampTicks(audioEnd, audioTimeBase),
      uncertainty: normalizeTimestampTicks(1, audioTimeBase),
      mappingStatus: audioStatus,
      gaps: audioGaps,
      commonOriginId,
    }),
    video: createReferenceMapping({
      analysisRunId,
      sourceMediaSha256: hash,
      stream: "VIDEO",
      timelineId: "video-stream-0",
      timeBase: videoTimeBase,
      coverageStart: normalizeTimestampTicks(videoStart, videoTimeBase),
      coverageEnd: normalizeTimestampTicks(videoEnd, videoTimeBase),
      uncertainty: normalizeTimestampTicks(1, videoTimeBase),
      commonOriginId,
    }),
    sourceMediaSha256: hash,
    analysisRunId,
  };
}

test("controlled H.264/PCM observations map through the shared rational eligibility service", () => {
  const input = mappings();
  const result = evaluateReferenceMappings(input);

  assert.equal(result.outcome, "AVAILABLE");
  assert.equal(result.offset?.numerator, -3n);
  assert.equal(result.offset?.denominator, 4n);
  assert.equal(result.overlap?.start.numerator, 3n);
  assert.equal(result.overlap?.start.denominator, 4n);
  assert.equal(result.overlap?.end.numerator, 7n);
  assert.equal(result.overlap?.end.denominator, 4n);
  assert.equal(result.uncertainty?.numerator, 49n);
  assert.equal(result.uncertainty?.denominator, 48000n);
  const bundle = createSynchronizationEvidenceBundle(result);
  assert.equal(bundle.evidence[0]?.status, "AVAILABLE");
  assert.equal(bundle.evidence[0]?.measurement.value, -0.75);
  assert.equal(bundle.ruleTraces[0]?.outcome, "SATISFIED");
});

test("reference alignment abstains on mismatched media hashes and unknown origins", () => {
  const input = mappings();
  input.audio.sourceMediaSha256 = "b".repeat(64);
  assert.equal(evaluateReferenceMappings(input).outcome, "INCOMPATIBLE_CLOCK_DOMAINS");

  const unknown = mappings();
  unknown.audio.origin = "UNSPECIFIED";
  assert.equal(evaluateReferenceMappings(unknown).outcome, "UNKNOWN_SOURCE_ORIGIN");
});

test("reference alignment rejects incomplete coverage, gaps, and incompatible common origins", () => {
  const incomplete = mappings({ audioStatus: "INCOMPLETE" });
  assert.equal(evaluateReferenceMappings(incomplete).outcome, "INSUFFICIENT_TIMESTAMP_COVERAGE");

  const withGap = mappings({
    audioGaps: [
      {
        start: normalizeTimestampTicks(48000, rationalTimeBase(1, 48000)),
        end: normalizeTimestampTicks(48001, rationalTimeBase(1, 48000)),
      },
    ],
  });
  assert.equal(evaluateReferenceMappings(withGap).outcome, "PACKET_GAPS");

  const incompatible = mappings();
  incompatible.audio.verifiedCommonOriginId = "different-origin";
  assert.equal(evaluateReferenceMappings(incompatible).outcome, "INCOMPATIBLE_CLOCK_DOMAINS");
});

test("reference alignment rejects incorrect stream identity", () => {
  const input = mappings();
  input.audio.stream = "VIDEO";
  assert.equal(evaluateReferenceMappings(input).outcome, "INCOMPATIBLE_CLOCK_DOMAINS");
});

test("reference alignment abstains for incomplete overlap, invalid mappings, and missing streams", () => {
  const noOverlap = mappings({ audioStart: 100800, audioEnd: 120000 });
  assert.equal(evaluateReferenceMappings(noOverlap).outcome, "INSUFFICIENT_TIMESTAMP_COVERAGE");

  const invalid = mappings();
  invalid.audio.mappingStatus = "INVALID";
  assert.equal(evaluateReferenceMappings(invalid).outcome, "INVALID_TIMESTAMP");

  const missingAudio = mappings();
  assert.equal(
    evaluateReferenceMappings({ ...missingAudio, audio: null }).outcome,
    "MISSING_AUDIO",
  );
  assert.equal(
    evaluateReferenceMappings({ ...missingAudio, video: null }).outcome,
    "MISSING_VIDEO",
  );
});

test("reference alignment preserves cancellation, processing failure, and unsupported-path abstentions", () => {
  const input = mappings();
  assert.equal(evaluateReferenceMappings({ ...input, cancelled: true }).outcome, "CANCELLED");
  assert.equal(
    evaluateReferenceMappings({ ...input, processingFailedReason: "Fixture decode failed." })
      .outcome,
    "PROCESSING_FAILED",
  );
  assert.equal(
    evaluateReferenceMappings({ ...input, decoderSupported: false }).outcome,
    "DECODER_UNSUPPORTED",
  );
});

test("negative source timestamps remain exact when a shared presentation origin is verified", () => {
  const input = mappings({ audioStart: -12000, audioEnd: 36000, videoStart: -500, videoEnd: 1500 });
  const negative = normalizeTimestampTicks(-500, rationalTimeBase(1, 1000));

  assert.equal(negative.numerator, -1n);
  assert.equal(negative.denominator, 2n);
  assert.equal(evaluateReferenceMappings(input).outcome, "AVAILABLE");
});

test("FFmpeg filter parsers preserve frame PTS, checksums, and spaced sample counts", () => {
  const video = readVideoFrames(
    "[Parsed_showinfo_0] n:   0 pts: -10 pts_time:-0.01 duration: 100 duration_time:0.1 checksum:ABCDEF12\n",
  );
  assert.deepEqual(
    video.map(({ index, pts, duration, checksum }) => ({
      index,
      pts,
      duration,
      checksum,
    })),
    [
      {
        index: 0,
        pts: -10n,
        duration: 100n,
        checksum: "abcdef12",
      },
    ],
  );

  const audio = readAudioFrames(
    "[Parsed_ashowinfo_0] n:0 pts:36000 pts_time:0.75 rate:48000\nnb_samples: 1024 checksum:00000000\n",
  );
  assert.deepEqual(audio, [{ index: 0, pts: 36000n, sampleCount: 1024 }]);
});

test("decoded PCM landmarks are computed from sample values and retain empty/invalid behavior", () => {
  const pcm = Buffer.alloc(12);
  pcm.writeInt16LE(1, 2);
  pcm.writeInt16LE(-1, 4);
  assert.deepEqual(nonZeroSampleRanges(pcm), [{ start: 1, endExclusive: 3 }]);
  assert.deepEqual(nonZeroSampleRanges(Buffer.alloc(0)), []);
  assert.throws(() => nonZeroSampleRanges(Buffer.from([0])), /incomplete 16-bit sample/);
});
