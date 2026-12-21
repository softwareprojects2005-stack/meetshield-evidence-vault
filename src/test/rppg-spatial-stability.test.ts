import { describe, expect, it } from "vitest";

import { FaceObservationSchema, type FaceObservation } from "@/lib/forensic/face-observation";
import { MAX_ANALYSIS_DURATION_SEC } from "@/lib/forensic-engine";
import {
  getRppgCandidateRegions,
  RPPG_MAX_FRAME_COUNT,
  RPPG_TARGET_RATE_HZ,
} from "@/lib/forensic/rppg-observation";
import { processRppgObservations } from "@/lib/forensic/rppg-processing";
import { RppgSpatialStabilityAccumulator } from "@/lib/forensic/rppg-spatial-stability";
import type { RppgSpatialStability } from "@/lib/forensic/rppg-spatial-stability-schema";
import type { RppgRegion } from "@/lib/forensic/rppg-observation";

function faceObservation(
  captureSequence: number,
  timestampSec: number,
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number } = {
    xmin: 0.2,
    ymin: 0.15,
    xmax: 0.8,
    ymax: 0.85,
  },
  status:
    "FACE_AVAILABLE" | "NO_FACE" | "MULTIPLE_FACES" | "LANDMARKS_UNAVAILABLE" = "FACE_AVAILABLE",
): FaceObservation {
  const faces =
    status === "FACE_AVAILABLE"
      ? [
          {
            faceIndex: 0,
            ...bounds,
            landmarkCount: 478,
            landmarkCoverage: 1,
            geometricPlausibility: "AVAILABLE" as const,
            faceSizeRatio: (bounds.xmax - bounds.xmin) * (bounds.ymax - bounds.ymin),
          },
        ]
      : status === "MULTIPLE_FACES"
        ? [
            {
              faceIndex: 0,
              ...bounds,
              landmarkCount: 478,
              landmarkCoverage: 1,
              geometricPlausibility: "AVAILABLE" as const,
              faceSizeRatio: 0.2,
            },
            {
              faceIndex: 1,
              ...bounds,
              xmin: bounds.xmin + 0.01,
              xmax: bounds.xmax + 0.01,
              landmarkCount: 478,
              landmarkCoverage: 1,
              geometricPlausibility: "AVAILABLE" as const,
              faceSizeRatio: 0.2,
            },
          ]
        : [];
  return FaceObservationSchema.parse({
    schemaVersion: "meetshield-face-sampler-v1",
    observationId: `face-${captureSequence}`,
    captureSequence,
    requestedTimestampSec: timestampSec,
    actualTimestampSec: timestampSec,
    status,
    processorStatus: "AVAILABLE",
    frameWidth: 320,
    frameHeight: 180,
    detectedFaceCount: faces.length,
    faces,
    failureReason: null,
  });
}

function addFaceFrame(
  accumulator: RppgSpatialStabilityAccumulator,
  captureSequence: number,
  timestampSec: number,
  bounds?: { xmin: number; ymin: number; xmax: number; ymax: number },
  selectedRegion: RppgRegion["kind"] | null = "FOREHEAD",
): void {
  const observation = faceObservation(captureSequence, timestampSec, bounds);
  const face = observation.faces[0];
  const candidates = face ? getRppgCandidateRegions(face, 320, 180) : [];
  accumulator.recordFrame({
    captureSequence,
    timestampSec,
    faceObservation: observation,
    candidateRegions: candidates,
    selectedRegion,
  });
}

function addFullDurationFrame(
  accumulator: RppgSpatialStabilityAccumulator,
  index: number,
  movement: "STABLE" | "CONTROLLED",
): void {
  const captureSequence = index === 509 ? index - 1 : index >= 677 ? index + 1 : index;
  const timestampSec =
    index === 425
      ? (index - 1) / RPPG_TARGET_RATE_HZ
      : index / RPPG_TARGET_RATE_HZ + (index >= 677 ? 0.05 : 0);

  if (index === 593) {
    accumulator.recordFrame({
      captureSequence,
      timestampSec: null,
      faceObservation: null,
      candidateRegions: [],
      selectedRegion: null,
    });
    return;
  }
  if (index === 341) {
    accumulator.recordFrame({
      captureSequence,
      timestampSec,
      faceObservation: null,
      candidateRegions: [],
      selectedRegion: null,
    });
    return;
  }
  if (index === 91 || index === 173) {
    const status = index === 91 ? "NO_FACE" : "MULTIPLE_FACES";
    accumulator.recordFrame({
      captureSequence,
      timestampSec,
      faceObservation: faceObservation(captureSequence, timestampSec, undefined, status),
      candidateRegions: [],
      selectedRegion: null,
    });
    return;
  }

  const shift = movement === "CONTROLLED" ? Math.sin(index * 0.03) * 0.001 : 0;
  const bounds = {
    xmin: 0.2 + shift,
    ymin: 0.15,
    xmax: 0.8 + shift,
    ymax: 0.85,
  };
  const observation = faceObservation(captureSequence, timestampSec, bounds);
  const face = observation.faces[0];
  const candidates = face ? getRppgCandidateRegions(face, 320, 180) : [];

  if (index === 257) {
    accumulator.recordFrame({
      captureSequence,
      timestampSec,
      faceObservation: observation,
      candidateRegions: [{ kind: "FOREHEAD", xmin: 0.2, ymin: 0.2, xmax: 1.01, ymax: 0.35 }],
      selectedRegion: "FOREHEAD",
    });
    return;
  }

  const availableCandidates =
    index === 761 ? candidates.filter((candidate) => candidate.kind === "FOREHEAD") : candidates;
  const selectedRegion = index === 761 || index % 2 === 0 ? "FOREHEAD" : "CHEEK";
  accumulator.recordFrame({
    captureSequence,
    timestampSec,
    faceObservation: observation,
    candidateRegions: availableCandidates,
    selectedRegion,
  });
}

function expectNullableFloatToMatch(actual: number | null, expected: number | null): void {
  if (actual === null || expected === null) {
    expect(actual).toBe(expected);
    return;
  }
  expect(actual).toBeCloseTo(expected, 12);
}

function expectRepeatableSummary(
  actual: RppgSpatialStability,
  expected: RppgSpatialStability,
): void {
  for (const field of [
    "sampleCount",
    "validSampleCount",
    "noFaceCount",
    "multipleFaceCount",
    "invalidGeometryCount",
    "invalidSequenceCount",
    "invalidTimestampCount",
    "regionSwitchCount",
  ] as const) {
    expect(actual[field]).toBe(expected[field]);
  }
  expect(actual.status).toBe(expected.status);
  expect(actual.conditions).toEqual(expected.conditions);
  expect(actual.limitations).toEqual(expected.limitations);
  expectNullableFloatToMatch(actual.validSampleFraction, expected.validSampleFraction);

  for (const region of ["FOREHEAD", "CHEEK"] as const) {
    const actualMetrics = actual.regions[region];
    const expectedMetrics = expected.regions[region];
    for (const field of [
      "candidateFrameCount",
      "selectedFrameCount",
      "consecutivePairCount",
      "nonOverlappingConsecutiveCount",
      "nonOverlappingFromInitialCount",
    ] as const) {
      expect(actualMetrics[field]).toBe(expectedMetrics[field]);
    }
    for (const field of [
      "meanConsecutiveDisplacementRoiDiagonals",
      "maximumConsecutiveDisplacementRoiDiagonals",
      "maximumCumulativeDisplacementRoiDiagonals",
      "maximumRelativeSizeChangeFraction",
    ] as const) {
      expectNullableFloatToMatch(actualMetrics[field], expectedMetrics[field]);
    }
  }
}

function expectSpatialAccountingConsistent(result: RppgSpatialStability): void {
  expect(result.validSampleCount).toBeLessThanOrEqual(result.sampleCount);
  expectNullableFloatToMatch(
    result.validSampleFraction,
    result.sampleCount === 0 ? null : result.validSampleCount / result.sampleCount,
  );
  for (const region of ["FOREHEAD", "CHEEK"] as const) {
    const metrics = result.regions[region];
    expect(metrics.candidateFrameCount).toBeLessThanOrEqual(result.validSampleCount);
    expect(metrics.selectedFrameCount).toBeLessThanOrEqual(metrics.candidateFrameCount);
    expect(metrics.consecutivePairCount).toBeLessThanOrEqual(
      Math.max(0, metrics.candidateFrameCount - 1),
    );
    expect(metrics.nonOverlappingConsecutiveCount).toBeLessThanOrEqual(
      metrics.consecutivePairCount,
    );
    expect(metrics.nonOverlappingFromInitialCount).toBeLessThanOrEqual(metrics.candidateFrameCount);
  }
}

function runFullDurationScenario(movement: "STABLE" | "CONTROLLED") {
  const frameCount = Math.min(
    RPPG_MAX_FRAME_COUNT,
    Math.max(1, Math.ceil(MAX_ANALYSIS_DURATION_SEC * RPPG_TARGET_RATE_HZ)),
  );
  const accumulator = new RppgSpatialStabilityAccumulator();
  for (let index = 0; index < frameCount; index++) {
    addFullDurationFrame(accumulator, index, movement);
  }
  expect(() =>
    accumulator.recordFrame({
      captureSequence: frameCount,
      timestampSec: MAX_ANALYSIS_DURATION_SEC,
      faceObservation: null,
      candidateRegions: [],
      selectedRegion: null,
    }),
  ).toThrow(RangeError);
  return { accumulator, frameCount };
}

describe("rPPG normalized spatial stability", () => {
  it("summarizes stable forehead and cheek candidates without retaining coordinates", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    for (let index = 0; index < 5; index++) {
      addFaceFrame(accumulator, index, index / 10);
    }

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("AVAILABLE");
    expect(result.validSampleFraction).toBe(1);
    expect(result.regions.FOREHEAD).toMatchObject({
      candidateFrameCount: 5,
      selectedFrameCount: 5,
      meanConsecutiveDisplacementRoiDiagonals: 0,
      nonOverlappingConsecutiveCount: 0,
    });
    expect(result.regions.CHEEK.candidateFrameCount).toBe(5);
    expect(result.regions.CHEEK.selectedFrameCount).toBe(0);
    expect(JSON.stringify(result)).not.toMatch(/"(xmin|ymin|xmax|ymax|faces|observations)"/);
  });

  it("reports gradual displacement independently for the existing forehead and cheek candidates", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    for (let index = 0; index < 5; index++) {
      const shift = index * 0.01;
      addFaceFrame(accumulator, index, index / 10, {
        xmin: 0.2 + shift,
        ymin: 0.15,
        xmax: 0.8 + shift,
        ymax: 0.85,
      });
    }

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("AVAILABLE");
    expect(result.regions.FOREHEAD.meanConsecutiveDisplacementRoiDiagonals).toBeGreaterThan(0);
    expect(result.regions.CHEEK.meanConsecutiveDisplacementRoiDiagonals).toBeGreaterThan(0);
    expect(result.regions.FOREHEAD.meanConsecutiveDisplacementRoiDiagonals).not.toBe(
      result.regions.CHEEK.meanConsecutiveDisplacementRoiDiagonals,
    );
    expect(result.regions.FOREHEAD.maximumCumulativeDisplacementRoiDiagonals).toBeGreaterThan(0);
  });

  it("reports face-box size changes and selected-region switches as limitations", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    addFaceFrame(accumulator, 0, 0, undefined, "FOREHEAD");
    addFaceFrame(accumulator, 1, 0.1, { xmin: 0.23, ymin: 0.18, xmax: 0.77, ymax: 0.82 }, "CHEEK");

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(result.regionSwitchCount).toBe(1);
    expect(result.regions.FOREHEAD.maximumRelativeSizeChangeFraction).toBeGreaterThan(0);
    expect(result.regions.CHEEK.maximumRelativeSizeChangeFraction).toBeGreaterThan(0);
  });

  it("marks abrupt non-overlapping ROI geometry insufficient instead of calling it a motion cause", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    addFaceFrame(accumulator, 0, 0, {
      xmin: 0.1,
      ymin: 0.15,
      xmax: 0.5,
      ymax: 0.85,
    });
    addFaceFrame(accumulator, 1, 0.1, {
      xmin: 0.7,
      ymin: 0.15,
      xmax: 0.99,
      ymax: 0.85,
    });

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("INSUFFICIENT_QUALITY");
    expect(result.regions.FOREHEAD.nonOverlappingConsecutiveCount).toBe(1);
    expect(result.regions.CHEEK.nonOverlappingConsecutiveCount).toBe(1);
    expect(result.limitations.join(" ")).toContain("camera");
    expect(result.limitations.join(" ")).not.toContain("subject movement detected");
  });

  it("reuses a single available candidate when the other candidate is too small", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    for (let index = 0; index < 2; index++) {
      const observation = faceObservation(index, index / 10);
      const face = observation.faces[0];
      const cheekCandidates = face
        ? getRppgCandidateRegions(face, 320, 180).filter((region) => region.kind === "CHEEK")
        : [];
      accumulator.recordFrame({
        captureSequence: index,
        timestampSec: index / 10,
        faceObservation: observation,
        candidateRegions: cheekCandidates,
        selectedRegion: "CHEEK",
      });
    }

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(result.validSampleCount).toBe(2);
    expect(result.regions.FOREHEAD.candidateFrameCount).toBe(0);
    expect(result.regions.CHEEK.candidateFrameCount).toBe(2);
  });

  it("records no-face and multiple-face frames and fails low spatial coverage", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    const first = faceObservation(0, 0);
    const firstFace = first.faces[0];
    accumulator.recordFrame({
      captureSequence: 0,
      timestampSec: 0,
      faceObservation: first,
      candidateRegions: firstFace ? getRppgCandidateRegions(firstFace, 320, 180) : [],
      selectedRegion: "FOREHEAD",
    });
    accumulator.recordFrame({
      captureSequence: 1,
      timestampSec: 0.1,
      faceObservation: faceObservation(1, 0.1, undefined, "NO_FACE"),
      candidateRegions: [],
      selectedRegion: null,
    });
    accumulator.recordFrame({
      captureSequence: 2,
      timestampSec: 0.2,
      faceObservation: faceObservation(2, 0.2, undefined, "MULTIPLE_FACES"),
      candidateRegions: [],
      selectedRegion: null,
    });
    addFaceFrame(accumulator, 3, 0.3);

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("INSUFFICIENT_QUALITY");
    expect(result.validSampleFraction).toBe(0.5);
    expect(result.noFaceCount).toBe(1);
    expect(result.multipleFaceCount).toBe(1);
    expect(
      result.conditions.find((condition) => condition.id === "SPATIAL_SAMPLE_COVERAGE"),
    ).toMatchObject({ status: "FAIL" });
  });

  it("accepts exactly the existing 75 percent valid-frame coverage", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    addFaceFrame(accumulator, 0, 0);
    addFaceFrame(accumulator, 1, 0.1);
    addFaceFrame(accumulator, 2, 0.2);
    accumulator.recordFrame({
      captureSequence: 3,
      timestampSec: 0.3,
      faceObservation: faceObservation(3, 0.3, undefined, "NO_FACE"),
      candidateRegions: [],
      selectedRegion: null,
    });

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(result.validSampleFraction).toBe(0.75);
    expect(
      result.conditions.find((condition) => condition.id === "SPATIAL_SAMPLE_COVERAGE"),
    ).toMatchObject({ status: "PASS" });
  });

  it("abstains cleanly when no frame supplies a usable face geometry", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    for (let index = 0; index < 3; index++) {
      accumulator.recordFrame({
        captureSequence: index,
        timestampSec: index / 10,
        faceObservation: faceObservation(index, index / 10, undefined, "NO_FACE"),
        candidateRegions: [],
        selectedRegion: null,
      });
    }

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("INSUFFICIENT_QUALITY");
    expect(result.validSampleCount).toBe(0);
    expect(result.validSampleFraction).toBe(0);
    expect(result.noFaceCount).toBe(3);
    expect(result.conditions.find((condition) => condition.id === "ROI_GEOMETRY")).toMatchObject({
      status: "FAIL",
    });
  });

  it("rejects duplicate timestamps and resets continuity around missing geometry", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    addFaceFrame(accumulator, 0, 0);
    addFaceFrame(accumulator, 1, 0);
    accumulator.recordFrame({
      captureSequence: 2,
      timestampSec: 0.2,
      faceObservation: faceObservation(2, 0.2, undefined, "LANDMARKS_UNAVAILABLE"),
      candidateRegions: [],
      selectedRegion: null,
    });
    addFaceFrame(accumulator, 3, 0.3);

    const result = accumulator.finish("AVAILABLE");

    expect(result.status).toBe("INSUFFICIENT_QUALITY");
    expect(result.invalidTimestampCount).toBe(1);
    expect(result.invalidGeometryCount).toBe(1);
    expect(result.regions.FOREHEAD.consecutivePairCount).toBe(0);
  });

  it("rejects duplicate capture sequences rather than treating them as spatial samples", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    addFaceFrame(accumulator, 0, 0);
    addFaceFrame(accumulator, 0, 0.1);
    addFaceFrame(accumulator, 1, 0.2);

    const result = accumulator.finish("AVAILABLE");

    expect(result.invalidSequenceCount).toBe(1);
    expect(result.invalidGeometryCount).toBe(0);
    expect(result.validSampleCount).toBe(2);
    expect(result.regions.FOREHEAD.consecutivePairCount).toBe(0);
  });

  it("counts a worker-reported invalid timestamp as unavailable rather than a face failure", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    accumulator.recordFrame({
      captureSequence: 0,
      timestampSec: 0,
      faceObservation: FaceObservationSchema.parse({
        schemaVersion: "meetshield-face-sampler-v1",
        observationId: "invalid-timestamp",
        captureSequence: 0,
        requestedTimestampSec: 0,
        actualTimestampSec: null,
        status: "INVALID_TIMESTAMP",
        processorStatus: "AVAILABLE",
        frameWidth: 320,
        frameHeight: 180,
        detectedFaceCount: 0,
        faces: [],
        failureReason: null,
      }),
      candidateRegions: [],
      selectedRegion: null,
    });

    const result = accumulator.finish("AVAILABLE");

    expect(result.invalidTimestampCount).toBe(1);
    expect(result.invalidGeometryCount).toBe(0);
    expect(result.status).toBe("INSUFFICIENT_QUALITY");
  });

  it("clears transient geometry on processor failure or cancellation", () => {
    for (const processorStatus of ["FAILED", "CANCELLED", "UNAVAILABLE"] as const) {
      const accumulator = new RppgSpatialStabilityAccumulator();
      addFaceFrame(accumulator, 0, 0);
      const result = accumulator.finish(processorStatus);

      expect(result.status).toBe(
        processorStatus === "UNAVAILABLE" ? "PROCESSING_UNAVAILABLE" : processorStatus,
      );
      expect(result.validSampleCount).toBe(0);
      expect(result.regions.FOREHEAD.candidateFrameCount).toBe(0);
      expect(result.conditions.every((condition) => condition.status === "NOT_EVALUATED")).toBe(
        true,
      );

      addFaceFrame(accumulator, 0, 0);
      const next = accumulator.finish("AVAILABLE");
      expect(next.sampleCount).toBe(1);
      expect(next.validSampleCount).toBe(1);
    }
  });

  it("repeats full-duration spatial summaries deterministically at the acquisition limit", () => {
    const stableRun = runFullDurationScenario("STABLE");
    const stable = stableRun.accumulator.finish("AVAILABLE");
    expect(stableRun.frameCount).toBe(RPPG_MAX_FRAME_COUNT);
    expect(stable.sampleCount).toBe(RPPG_MAX_FRAME_COUNT);
    expectSpatialAccountingConsistent(stable);
    expect(stable.validSampleCount).toBe(RPPG_MAX_FRAME_COUNT - 7);
    expect(stable.validSampleFraction).toBeCloseTo(
      stable.validSampleCount / RPPG_MAX_FRAME_COUNT,
      12,
    );
    expect(stable.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(stable.noFaceCount).toBe(1);
    expect(stable.multipleFaceCount).toBe(1);
    expect(stable.invalidGeometryCount).toBe(2);
    expect(stable.invalidSequenceCount).toBe(1);
    expect(stable.invalidTimestampCount).toBe(2);
    expect(stable.regions.FOREHEAD.candidateFrameCount).toBe(stable.validSampleCount);
    expect(stable.regions.CHEEK.candidateFrameCount).toBe(stable.validSampleCount - 1);
    expect(
      stable.regions.FOREHEAD.selectedFrameCount + stable.regions.CHEEK.selectedFrameCount,
    ).toBe(stable.validSampleCount);
    expect(stable.regions.FOREHEAD.consecutivePairCount).toBeGreaterThan(0);
    expect(stable.regions.CHEEK.consecutivePairCount).toBeGreaterThan(0);
    expect(stable.regions.FOREHEAD.meanConsecutiveDisplacementRoiDiagonals).toBe(0);
    expect(stable.regions.CHEEK.meanConsecutiveDisplacementRoiDiagonals).toBe(0);
    expect(stable.regions.FOREHEAD.maximumCumulativeDisplacementRoiDiagonals).toBe(0);
    expect(stable.regions.CHEEK.maximumCumulativeDisplacementRoiDiagonals).toBe(0);
    expect(stable.regions.FOREHEAD.nonOverlappingConsecutiveCount).toBe(0);
    expect(stable.regions.CHEEK.nonOverlappingConsecutiveCount).toBe(0);
    expect(
      stable.conditions.find((condition) => condition.id === "SPATIAL_SAMPLE_COVERAGE")?.status,
    ).toBe("PASS");
    expect(
      stable.conditions.find((condition) => condition.id === "ROI_TEMPORAL_CONTINUITY")?.status,
    ).toBe("PASS");
    expect(JSON.stringify(stable)).not.toMatch(/"(xmin|ymin|xmax|ymax|faces|observations)"/);

    const movementRuns = Array.from({ length: 3 }, () => runFullDurationScenario("CONTROLLED"));
    const movementSummaries = movementRuns.map(({ accumulator }) =>
      accumulator.finish("AVAILABLE"),
    );
    for (const summary of movementSummaries.slice(1)) {
      expectRepeatableSummary(summary, movementSummaries[0]!);
      expectSpatialAccountingConsistent(summary);
    }
    expect(movementSummaries[0]?.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(
      movementSummaries[0]?.regions.FOREHEAD.meanConsecutiveDisplacementRoiDiagonals,
    ).toBeGreaterThan(0);
    expect(
      movementSummaries[0]?.regions.FOREHEAD.maximumCumulativeDisplacementRoiDiagonals,
    ).toBeGreaterThan(0);
    expect(movementSummaries[0]?.regions.FOREHEAD.nonOverlappingConsecutiveCount).toBe(0);
    expect(movementSummaries[0]?.regions.CHEEK.nonOverlappingConsecutiveCount).toBe(0);

    const inadequateAccumulator = new RppgSpatialStabilityAccumulator();
    for (let index = 0; index < stableRun.frameCount; index++) {
      addFaceFrame(
        inadequateAccumulator,
        index,
        index / RPPG_TARGET_RATE_HZ,
        index === stableRun.frameCount - 1
          ? { xmin: 0.7, ymin: 0.15, xmax: 0.99, ymax: 0.85 }
          : undefined,
      );
    }
    const inadequate = inadequateAccumulator.finish("AVAILABLE");
    expect(inadequate.status).toBe("INSUFFICIENT_QUALITY");
    expectSpatialAccountingConsistent(inadequate);
    expect(inadequate.regions.FOREHEAD.nonOverlappingConsecutiveCount).toBe(1);
    expect(inadequate.regions.CHEEK.nonOverlappingConsecutiveCount).toBe(1);

    const maximumDurationChannelObservations = Array.from(
      { length: stableRun.frameCount },
      (_, index) => {
        const timestampSec = index / RPPG_TARGET_RATE_HZ;
        const greenMean = 120 + 20 * Math.sin(2 * Math.PI * timestampSec);
        return {
          captureSequence: index,
          requestedTimestampSec: timestampSec,
          actualTimestampSec: timestampSec,
          redMean: 140,
          greenMean,
          blueMean: 110,
          usablePixelFraction: 0.8,
          luminanceMean: 0.299 * 140 + 0.587 * greenMean + 0.114 * 110,
          saturationMean: 0.25,
          clippedPixelFraction: 0.01,
          roiKind: "FOREHEAD" as const,
          valid: true,
          reason: null,
        };
      },
    );
    const gatedProcessing = processRppgObservations({
      observations: maximumDurationChannelObservations,
      processorStatus: "AVAILABLE",
      spatialStability: inadequate,
    });
    expect(gatedProcessing.status).toBe("INSUFFICIENT_QUALITY");
    expect(gatedProcessing.spectrum).toEqual([]);
    expect(gatedProcessing.dominantFrequencyHz).toBeNull();

    for (const { accumulator, frameCount } of movementRuns) {
      expect(frameCount).toBe(RPPG_MAX_FRAME_COUNT);
      addFaceFrame(accumulator, 0, 0);
      expect(accumulator.finish("AVAILABLE").sampleCount).toBe(1);
    }
    addFaceFrame(stableRun.accumulator, 0, 0);
    expect(stableRun.accumulator.finish("AVAILABLE").sampleCount).toBe(1);
  });
});
