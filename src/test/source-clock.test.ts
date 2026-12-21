import { describe, expect, it } from "vitest";

import { EvidenceBundleSchema } from "@/lib/forensic/evidence-schema";
import { createSynchronizationEvidenceBundle } from "@/lib/forensic/source-clock-evidence-adapter";
import {
  alignStreamMappings,
  compareRational,
  normalizeTimestampTicks,
  rationalInterval,
  rationalIntervalDuration,
  rationalTimeBase,
  subtractRational,
  SYNCHRONIZATION_SUPPORT_MATRIX,
  type StreamTimelineMapping,
} from "@/lib/forensic/source-clock";

function mapping(overrides: Partial<StreamTimelineMapping>): StreamTimelineMapping {
  const timeBase = rationalTimeBase(1, 1000);
  const start = normalizeTimestampTicks(1000, timeBase);
  const end = normalizeTimestampTicks(3000, timeBase);
  return {
    analysisRunId: "run-1",
    sourceMediaSha256: "a".repeat(64),
    stream: "AUDIO",
    timelineId: "audio-test",
    origin: "CONTAINER_PRESENTATION",
    mappingStatus: "VERIFIED",
    mappingMethod: "Test-only rational mapping",
    mappingVersion: "test-v1",
    timeBase,
    coverage: rationalInterval(start, end),
    gaps: [],
    discontinuities: [],
    uncertainty: normalizeTimestampTicks(1, rationalTimeBase(1, 1000)),
    coverageComplete: true,
    verifiedCommonOriginId: "common-source-origin",
    decoderProvenance: "synthetic-test",
    container: "synthetic",
    codec: "synthetic",
    codecBoundaryTreatment: "VERIFIED",
    primingSamples: 0n,
    preSkipSamples: 0n,
    finalDiscardSamples: 0n,
    editListVerified: true,
    gapHandlingVerified: true,
    ...overrides,
  };
}

describe("source-clock rational mappings", () => {
  it("rejects zero and negative rational denominators instead of comparing them as equal", () => {
    expect(() =>
      compareRational({ numerator: 1n, denominator: 0n }, { numerator: 1n, denominator: 1n }),
    ).toThrow(/positive denominators/);
    expect(() =>
      compareRational({ numerator: 1n, denominator: -1n }, { numerator: 1n, denominator: 1n }),
    ).toThrow(/positive denominators/);
    expect(() => normalizeTimestampTicks(1, { numerator: 1, denominator: 1 })).not.toThrow();
    expect(() =>
      alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio: mapping({
          coverage: {
            start: { numerator: 0n, denominator: 0n },
            end: { numerator: 1n, denominator: 1n },
          },
        }),
        video: mapping({ stream: "VIDEO", timelineId: "video-test" }),
      }),
    ).not.toThrow();
  });

  it("normalizes AAC-style 48000 Hz ticks exactly and preserves a 1024-sample priming rational", () => {
    const timeBase = rationalTimeBase(1, 48000);
    const priming = normalizeTimestampTicks(1024, timeBase);

    expect(priming.numerator).toBe(8n);
    expect(priming.denominator).toBe(375n);
  });

  it("computes exact interval duration and stream offset without floating accumulation", () => {
    const timeBase = rationalTimeBase(1, 1000);
    const start = normalizeTimestampTicks(1250, timeBase);
    const end = normalizeTimestampTicks(3250, timeBase);
    const interval = rationalInterval(start, end);
    const duration = rationalIntervalDuration(interval);
    const offset = subtractRational(end, start);

    expect(duration.numerator).toBe(2n);
    expect(duration.denominator).toBe(1n);
    expect(offset.numerator).toBe(2n);
    expect(offset.denominator).toBe(1n);
  });

  it("sorts rational timestamps across different time bases", () => {
    const oneMillis = normalizeTimestampTicks(1, rationalTimeBase(1, 1000));
    const fortyEightKhzOneTick = normalizeTimestampTicks(48, rationalTimeBase(1, 48000));
    expect(compareRational(oneMillis, fortyEightKhzOneTick)).toBe(0);
  });
});

describe("AV synchronization eligibility", () => {
  it("returns AVAILABLE only for a verified common origin, complete coverage and no gaps", () => {
    const audio = mapping({ stream: "AUDIO", timelineId: "audio-verified" });
    const video = mapping({
      stream: "VIDEO",
      timelineId: "video-verified",
      coverage: rationalInterval(
        normalizeTimestampTicks(500, rationalTimeBase(1, 1000)),
        normalizeTimestampTicks(4000, rationalTimeBase(1, 1000)),
      ),
    });

    const result = alignStreamMappings({
      analysisRunId: "run-1",
      sourceMediaSha256: "a".repeat(64),
      audio,
      video,
    });

    expect(result.outcome).toBe("AVAILABLE");
    expect(result.commonOriginId).toBe("common-source-origin");
    expect(result.offset?.numerator).toBe(-1n);
    expect(result.offset?.denominator).toBe(2n);
  });

  it("abstains on browser-local decoded-buffer and HTML-media clocks with unspecified origin", () => {
    const audio = mapping({
      stream: "AUDIO",
      origin: "UNSPECIFIED",
      mappingStatus: "UNKNOWN",
      timelineId: "audio-decoded-zero",
    });
    const video = mapping({
      stream: "VIDEO",
      origin: "HTML_MEDIA_TIMELINE",
      mappingStatus: "INCOMPLETE",
      timelineId: "video-html",
      verifiedCommonOriginId: null,
    });

    const result = alignStreamMappings({
      analysisRunId: "run-1",
      sourceMediaSha256: "a".repeat(64),
      audio,
      video,
    });

    expect(result.outcome).toBe("UNKNOWN_SOURCE_ORIGIN");
    expect(result.offset).toBeNull();
  });

  it.each(["DECODED_STREAM_ZERO", "HTML_MEDIA_TIMELINE"] as const)(
    "abstains when %s is incorrectly asserted as a verified common origin",
    (origin) => {
      const audio = mapping({ stream: "AUDIO", origin });
      const video = mapping({ stream: "VIDEO", timelineId: "video-test", origin });
      const result = alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio,
        video,
      });

      expect(result.outcome).toBe("UNKNOWN_SOURCE_ORIGIN");
      expect(result.offset).toBeNull();
      expect(result.commonOriginId).toBeNull();
    },
  );

  it("preserves packet-gap and cancellation abstentions", () => {
    const gap = normalizeTimestampTicks(512, rationalTimeBase(1, 1000));
    const audio = mapping({
      gaps: [
        {
          start: gap,
          end: normalizeTimestampTicks(768, rationalTimeBase(1, 1000)),
        },
      ],
    });
    const video = mapping({ stream: "VIDEO", timelineId: "video-test" });

    const gapResult = alignStreamMappings({
      analysisRunId: "run-1",
      sourceMediaSha256: "a".repeat(64),
      audio,
      video,
    });
    expect(gapResult.outcome).toBe("PACKET_GAPS");
    expect(gapResult.gapsPreserved).toBe(true);

    const cancelled = alignStreamMappings({
      analysisRunId: "run-1",
      sourceMediaSha256: "a".repeat(64),
      audio,
      video,
      cancelled: true,
    });
    expect(cancelled.outcome).toBe("CANCELLED");
  });

  it("abstains for missing streams, incomplete coverage and mismatched source runs", () => {
    const audio = mapping({ coverageComplete: false });
    const video = mapping({ stream: "VIDEO", timelineId: "video-test" });

    expect(
      alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio: null,
        video,
      }).outcome,
    ).toBe("MISSING_AUDIO");

    expect(
      alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio,
        video,
      }).outcome,
    ).toBe("INCOMPLETE_STREAM_COVERAGE");

    expect(
      alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio: mapping({ analysisRunId: "other-run" }),
        video,
      }).outcome,
    ).toBe("INCOMPATIBLE_CLOCK_DOMAINS");

    expect(
      alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio: mapping({ sourceMediaSha256: "b".repeat(64) }),
        video,
      }).outcome,
    ).toBe("INCOMPATIBLE_CLOCK_DOMAINS");
  });

  it("rejects inconsistent stream identities and negative mapping uncertainty", () => {
    const audio = mapping({ stream: "VIDEO", timelineId: "wrong-stream" });
    const video = mapping({ stream: "VIDEO", timelineId: "video-test" });
    expect(
      alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio,
        video,
      }).outcome,
    ).toBe("INCOMPATIBLE_CLOCK_DOMAINS");

    expect(
      alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio: mapping({
          uncertainty: { numerator: -1n, denominator: 1000n },
        }),
        video: mapping({ stream: "VIDEO", timelineId: "video-test" }),
      }).outcome,
    ).toBe("INCOMPATIBLE_CLOCK_DOMAINS");
  });

  it("accepts a negative rational position only in a verified common-origin mapping", () => {
    const timeBase = rationalTimeBase(1, 1000);
    const audio = mapping({
      origin: "CONTAINER_PRESENTATION",
      coverage: rationalInterval(
        { numerator: -500n, denominator: 1000n },
        normalizeTimestampTicks(500, timeBase),
      ),
    });
    const video = mapping({
      stream: "VIDEO",
      timelineId: "video-test",
      origin: "CONTAINER_PRESENTATION",
      coverage: rationalInterval(
        { numerator: -500n, denominator: 1000n },
        normalizeTimestampTicks(500, timeBase),
      ),
    });
    const alignment = alignStreamMappings({
      analysisRunId: "run-1",
      sourceMediaSha256: "a".repeat(64),
      audio,
      video,
    });
    expect(alignment.outcome).toBe("AVAILABLE");
    expect(alignment.commonOrigin).toBe("CONTAINER_PRESENTATION");
    const bundle = createSynchronizationEvidenceBundle(alignment);
    expect(EvidenceBundleSchema.safeParse(bundle).success).toBe(true);
    expect(bundle.evidence[0]?.sourceInterval).toBeNull();
    expect(bundle.evidence[0]?.uncertainty.lowerBound).toBe(-0.002);
    expect(bundle.evidence[0]?.uncertainty.upperBound).toBe(0.002);
  });

  it("exposes an evidence adapter that never fabricates an offset for an abstention", () => {
    const alignment = alignStreamMappings({
      analysisRunId: "run-1",
      sourceMediaSha256: "a".repeat(64),
      audio: mapping({
        stream: "AUDIO",
        origin: "UNSPECIFIED",
        mappingStatus: "UNKNOWN",
      }),
      video: mapping({
        stream: "VIDEO",
        origin: "HTML_MEDIA_TIMELINE",
        mappingStatus: "INCOMPLETE",
        verifiedCommonOriginId: null,
      }),
    });
    const bundle = createSynchronizationEvidenceBundle(alignment);
    expect(EvidenceBundleSchema.safeParse(bundle).success).toBe(true);
    expect(bundle.evidence[0]?.status).toBe("UNAVAILABLE");
    expect(bundle.evidence[0]?.measurement.value).toBeNull();
    expect(bundle.ruleTraces[0]?.outcome).toBe("ABSTAINED");
  });

  it("rejects verified clocks until codec boundaries are explicitly verified", () => {
    const audio = mapping({
      codecBoundaryTreatment: "UNVERIFIED",
      editListVerified: false,
      gapHandlingVerified: false,
    });
    const video = mapping({ stream: "VIDEO", timelineId: "video-test" });
    expect(
      alignStreamMappings({
        analysisRunId: "run-1",
        sourceMediaSha256: "a".repeat(64),
        audio,
        video,
      }).outcome,
    ).toBe("DECODER_UNSUPPORTED");
  });

  it("documents verified, limited and unsupported capability paths", () => {
    expect(SYNCHRONIZATION_SUPPORT_MATRIX.length).toBeGreaterThanOrEqual(4);
    expect(
      SYNCHRONIZATION_SUPPORT_MATRIX.every(
        (path) => typeof path.synchronizationEligible === "boolean",
      ),
    ).toBe(true);
    expect(
      SYNCHRONIZATION_SUPPORT_MATRIX.some(
        (path) => path.codec === "H264/AAC" && !path.synchronizationEligible,
      ),
    ).toBe(true);
    expect(
      SYNCHRONIZATION_SUPPORT_MATRIX.some(
        (path) =>
          path.status === "IMPLEMENTED_AND_VERIFIED" &&
          path.container.includes("research reference only") &&
          !path.synchronizationEligible,
      ),
    ).toBe(true);
  });
});
