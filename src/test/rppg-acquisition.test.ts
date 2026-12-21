import { afterEach, describe, expect, it, vi } from "vitest";

import { FaceSampler } from "@/lib/forensic/face-sampler";
import * as sharedFrameSampling from "@/lib/forensic/shared-frame-sampling";
import {
  buildChronologicalReviewTimeline,
  deriveEvidenceOverview,
} from "@/lib/forensic/evidence-review";
import { acquireRppgObservations } from "@/lib/forensic/rppg-acquisition";
import { createRppgEvidenceBundle } from "@/lib/forensic/rppg-evidence-adapter";
import {
  RPPG_ACQUISITION_CONFIG_VERSION,
  RPPG_ACQUISITION_ENGINE_VERSION,
  RPPG_TARGET_RATE_HZ,
  aggregateRppgObservations,
  getRppgCandidateRegions,
  type RppgChannelObservation,
  type RppgAcquisitionResult,
} from "@/lib/forensic/rppg-observation";
import { FaceObservationSchema } from "@/lib/forensic/face-observation";
import { RppgSpatialStabilityAccumulator } from "@/lib/forensic/rppg-spatial-stability";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function observation(
  captureSequence: number,
  timestampSec: number,
  overrides: Partial<RppgChannelObservation> = {},
): RppgChannelObservation {
  return {
    captureSequence,
    requestedTimestampSec: timestampSec,
    actualTimestampSec: timestampSec,
    redMean: 140,
    greenMean: 120,
    blueMean: 110,
    usablePixelFraction: 0.8,
    luminanceMean: 130,
    saturationMean: 0.25,
    clippedPixelFraction: 0.01,
    roiKind: "FOREHEAD",
    valid: true,
    reason: null,
    ...overrides,
  };
}

function faceFrame(captureSequence: number, timestampSec: number) {
  return FaceObservationSchema.parse({
    schemaVersion: "meetshield-face-sampler-v1",
    observationId: `face-${captureSequence}`,
    captureSequence,
    requestedTimestampSec: timestampSec,
    actualTimestampSec: timestampSec,
    status: "FACE_AVAILABLE",
    processorStatus: "AVAILABLE",
    frameWidth: 320,
    frameHeight: 180,
    detectedFaceCount: 1,
    faces: [
      {
        faceIndex: 0,
        xmin: 0.2,
        ymin: 0.15,
        xmax: 0.8,
        ymax: 0.85,
        landmarkCount: 478,
        landmarkCoverage: 1,
        geometricPlausibility: "AVAILABLE",
        faceSizeRatio: 0.42,
      },
    ],
    failureReason: null,
  });
}

function stableSpatialResult() {
  const accumulator = new RppgSpatialStabilityAccumulator();
  for (let index = 0; index < 3; index++) {
    const faceObservation = faceFrame(index, index / 10);
    accumulator.recordFrame({
      captureSequence: index,
      timestampSec: index / 10,
      faceObservation,
      candidateRegions: getRppgCandidateRegions(faceObservation.faces[0]!, 320, 180),
      selectedRegion: "FOREHEAD",
    });
  }
  return accumulator.finish("AVAILABLE");
}

describe("rPPG optical acquisition foundation", () => {
  it("creates deterministic forehead and cheek candidates inside a single valid face", () => {
    const face = FaceObservationSchema.parse({
      schemaVersion: "meetshield-face-sampler-v1",
      observationId: "face-observation-001",
      captureSequence: 0,
      requestedTimestampSec: 0,
      actualTimestampSec: 0,
      status: "FACE_AVAILABLE",
      processorStatus: "AVAILABLE",
      frameWidth: 320,
      frameHeight: 180,
      detectedFaceCount: 1,
      faces: [
        {
          faceIndex: 0,
          xmin: 0.2,
          ymin: 0.15,
          xmax: 0.7,
          ymax: 0.85,
          landmarkCount: 478,
          landmarkCoverage: 1,
          geometricPlausibility: "AVAILABLE",
          faceSizeRatio: 0.35,
        },
      ],
      failureReason: null,
    }).faces[0];

    expect(face).toBeDefined();
    const regions = getRppgCandidateRegions(face!, 320, 180);
    expect(regions.map((region) => region.kind)).toEqual(["FOREHEAD", "CHEEK"]);
  });

  it("preserves actual intervals and marks dropped frames rather than interpolating", () => {
    const observations = [
      observation(0, 0),
      observation(1, 0.25),
      observation(2, 0.55),
      observation(3, 0.55, {
        actualTimestampSec: null,
        redMean: null,
        greenMean: null,
        blueMean: null,
        valid: false,
        reason: "Post-seek timestamp was duplicated.",
      }),
      observation(4, 1.15),
    ];

    const quality = aggregateRppgObservations(observations, "AVAILABLE");
    expect(quality.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(quality.validFrameFraction).toBeCloseTo(0.8);
    expect(quality.medianIntervalSec).toBeCloseTo(0.3);
    expect(quality.effectiveSampleRateHz).toBeCloseTo(3.333333, 5);
    expect(quality.longestGapSec).toBeCloseTo(0.6);
    expect(quality.missingObservationCount).toBe(1);
  });

  it("abstains for unavailable, failed and cancelled processor states", () => {
    for (const processorStatus of ["UNAVAILABLE", "FAILED", "CANCELLED"] as const) {
      const quality = aggregateRppgObservations([], processorStatus);
      expect(quality.status).toBe(
        processorStatus === "CANCELLED"
          ? "CANCELLED"
          : processorStatus === "FAILED"
            ? "FAILED"
            : "PROCESSING_UNAVAILABLE",
      );
      expect(quality.validFrameFraction).toBeNull();
      expect(quality.conditions.every((condition) => condition.status === "NOT_EVALUATED")).toBe(
        true,
      );
    }
  });

  it("maps aggregate acquisition evidence into the versioned evidence bundle", () => {
    const observations = [observation(0, 0), observation(1, 0.2), observation(2, 0.4)];
    const quality = aggregateRppgObservations(observations, "AVAILABLE");
    const result: RppgAcquisitionResult = {
      engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
      configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
      processorStatus: "AVAILABLE",
      targetRateHz: RPPG_TARGET_RATE_HZ,
      observations,
      quality,
      spatialStability: stableSpatialResult(),
      limitations: ["Acquisition is experimental and unvalidated."],
    };

    const bundle = createRppgEvidenceBundle(result);
    expect(bundle.evidence).toHaveLength(28 + observations.length);
    expect(bundle.evidence.every((record) => record.branch === "RPPG")).toBe(true);
    expect(bundle.evidence.every((record) => record.sourceInterval !== null)).toBe(true);
    expect(bundle.evidence.some((record) => record.category === "rppg_spatial_stability")).toBe(
      true,
    );
    expect(
      bundle.evidence.find(
        (record) => record.measurement.metric === "rppg_spatial_forehead_mean_displacement",
      )?.status,
    ).toBe("AVAILABLE");
    expect(JSON.stringify(bundle)).not.toMatch(/"(xmin|ymin|xmax|ymax|faces|observations)"/);
    expect(bundle.ruleTraces).toHaveLength(2);
    expect(bundle.ruleTraces[0]?.ruleId).toBe("meetshield-rppg-acquisition-gates-v1");
    expect(bundle.ruleTraces[1]?.ruleId).toBe("meetshield-rppg-spatial-stability-v1");
  });

  it("exports timestamped frame outcomes with honest status and no channel or face data", () => {
    const observations = [
      observation(4, 1, { actualTimestampSec: 1.04 }),
      observation(5, 1.2, {
        valid: false,
        reason: "No usable candidate ROI was available.",
      }),
      observation(6, 1.4, {
        actualTimestampSec: null,
        valid: false,
        reason: "Actual timestamp unavailable.",
      }),
    ];
    const result: RppgAcquisitionResult = {
      engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
      configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
      processorStatus: "AVAILABLE",
      targetRateHz: RPPG_TARGET_RATE_HZ,
      observations,
      quality: aggregateRppgObservations(observations, "AVAILABLE"),
      spatialStability: stableSpatialResult(),
      limitations: [],
    };

    const bundle = createRppgEvidenceBundle(result);
    const frameRecords = bundle.evidence.filter(
      (record) => record.category === "rppg_acquisition_observation",
    );
    const rejected = frameRecords.find(
      (record) => record.preprocessing.configuration["captureSequence"] === 5,
    );
    const timeline = buildChronologicalReviewTimeline(bundle);

    expect(frameRecords).toHaveLength(3);
    expect(frameRecords[0]?.sourceInterval).toMatchObject({
      startSec: 1.04,
      endSec: 1.04,
      requestedStartSec: 1,
      requestedEndSec: 1,
      timeBase: { origin: "HTML_MEDIA_TIMELINE" },
    });
    expect(rejected).toMatchObject({
      status: "INSUFFICIENT_QUALITY",
      measurement: { value: null },
      quality: {
        status: "FAIL",
        conditions: [
          {
            id: "FRAME_OPTICAL_VALIDITY",
            status: "FAIL",
            observed: "No usable candidate ROI was available.",
          },
        ],
      },
    });
    expect(bundle.ruleTraces[0]?.inputEvidenceIds).toContain(rejected?.id);
    expect(
      timeline.placed.filter((item) => item.record.category === "rppg_acquisition_observation"),
    ).toHaveLength(2);
    expect(
      timeline.unplaced.filter((item) => item.record.category === "rppg_acquisition_observation"),
    ).toHaveLength(1);
    expect(deriveEvidenceOverview(bundle).pointObservationCount).toBe(3);
    expect(JSON.stringify(frameRecords)).not.toMatch(
      /"(redMean|greenMean|blueMean|usablePixelFraction|luminanceMean|saturationMean|clippedPixelFraction|xmin|ymin|xmax|ymax|faces|landmarks)"/,
    );
  });

  it("does not promote partial frame records when the acquisition processor failed", () => {
    const observations = [observation(0, 0.1)];
    const result: RppgAcquisitionResult = {
      engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
      configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
      processorStatus: "FAILED",
      targetRateHz: RPPG_TARGET_RATE_HZ,
      observations,
      quality: aggregateRppgObservations(observations, "FAILED"),
      spatialStability: stableSpatialResult(),
      limitations: ["Acquisition processor failed."],
    };

    const frameRecord = createRppgEvidenceBundle(result).evidence.find(
      (record) => record.category === "rppg_acquisition_observation",
    );

    expect(frameRecord).toMatchObject({
      status: "UNAVAILABLE",
      measurement: { value: null },
      quality: {
        status: "UNASSESSED",
        conditions: [{ status: "NOT_EVALUATED", observed: null }],
      },
    });
  });

  it("preserves partial acquisition and reports unexpected seek errors as failed", async () => {
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn((_left: number, _top: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let offset = 0; offset < data.length; offset += 4) {
          data[offset] = 140;
          data[offset + 1] = 120;
          data[offset + 2] = 110;
          data[offset + 3] = 255;
        }
        return { data };
      }),
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
    };
    const recoveryCanvas = { ...canvas };
    const canvases = [canvas, recoveryCanvas];
    let canvasIndex = 0;
    const bitmaps: Array<{ close: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal("document", {
      createElement: vi.fn(() => canvases[canvasIndex++]!),
    });
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        const bitmap = { close: vi.fn() };
        bitmaps.push(bitmap);
        return bitmap;
      }),
    );
    const seek = vi
      .spyOn(sharedFrameSampling, "seekVideoFrame")
      .mockImplementationOnce(async (_video, requestedTimestamp) => requestedTimestamp)
      .mockRejectedValueOnce(new Error("Synthetic decoder seek failure."));
    const faceSampler = new FaceSampler();
    vi.spyOn(faceSampler, "getStatus").mockReturnValue("AVAILABLE");
    vi.spyOn(faceSampler, "getFailureReason").mockReturnValue(null);
    vi.spyOn(faceSampler, "processFrame").mockImplementation(async (params) => {
      if (params.actualTimestampSec === null) {
        throw new Error("The test fixture expected an actual media timestamp.");
      }
      return faceFrame(params.captureSequence, params.actualTimestampSec);
    });

    const result = await acquireRppgObservations({
      video: {} as HTMLVideoElement,
      durationSec: 0.2,
      frameWidth: 320,
      frameHeight: 180,
      faceSampler,
      signal: undefined,
    });

    expect(result.processorStatus).toBe("FAILED");
    expect(result.quality.status).toBe("FAILED");
    expect(result.observations).toHaveLength(1);
    expect(result.limitations.join(" ")).toContain("Synthetic decoder seek failure.");
    expect(bitmaps).toHaveLength(1);
    expect(bitmaps[0]?.close).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);

    seek.mockImplementation(async (_video, requestedTimestamp) => requestedTimestamp);
    const recoverySampler = new FaceSampler();
    vi.spyOn(recoverySampler, "getStatus").mockReturnValue("AVAILABLE");
    vi.spyOn(recoverySampler, "processFrame").mockImplementation(async (params) => {
      if (params.actualTimestampSec === null) {
        throw new Error("The test fixture expected an actual media timestamp.");
      }
      return faceFrame(params.captureSequence, params.actualTimestampSec);
    });
    const recovered = await acquireRppgObservations({
      video: {} as HTMLVideoElement,
      durationSec: 0.2,
      frameWidth: 320,
      frameHeight: 180,
      faceSampler: recoverySampler,
      signal: undefined,
    });
    expect(recovered.processorStatus).toBe("AVAILABLE");
    expect(recovered.spatialStability.status).toBe("AVAILABLE");
    expect(bitmaps).toHaveLength(3);
    for (const bitmap of bitmaps) {
      expect(bitmap.close).toHaveBeenCalledOnce();
    }
    expect(recoveryCanvas.width).toBe(0);
    expect(recoveryCanvas.height).toBe(0);
  });

  it("releases the canvas when its 2D context is missing or throws", async () => {
    const missingContextCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
    };
    const throwingContextCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => {
        throw new Error("Synthetic canvas context failure.");
      }),
    };
    const canvases = [missingContextCanvas, throwingContextCanvas];
    let canvasIndex = 0;
    vi.stubGlobal("document", {
      createElement: vi.fn(() => canvases[canvasIndex++]!),
    });
    const faceSampler = new FaceSampler();
    vi.spyOn(faceSampler, "getStatus").mockReturnValue("AVAILABLE");

    const unavailable = await acquireRppgObservations({
      video: {} as HTMLVideoElement,
      durationSec: 1,
      frameWidth: 320,
      frameHeight: 180,
      faceSampler,
      signal: undefined,
    });
    expect(unavailable.processorStatus).toBe("FAILED");
    expect(missingContextCanvas.width).toBe(0);
    expect(missingContextCanvas.height).toBe(0);

    await expect(
      acquireRppgObservations({
        video: {} as HTMLVideoElement,
        durationSec: 1,
        frameWidth: 320,
        frameHeight: 180,
        faceSampler,
        signal: undefined,
      }),
    ).rejects.toThrow("Synthetic canvas context failure.");
    expect(throwingContextCanvas.width).toBe(0);
    expect(throwingContextCanvas.height).toBe(0);
  });

  it("closes an acquired bitmap on cancellation and allows an independent retry", async () => {
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn((_left: number, _top: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let offset = 0; offset < data.length; offset += 4) {
          data[offset] = 140;
          data[offset + 1] = 120;
          data[offset + 2] = 110;
          data[offset + 3] = 255;
        }
        return { data };
      }),
    };
    const canvas = { width: 0, height: 0, getContext: () => context };
    const recoveryCanvas = { ...canvas };
    const canvases = [canvas, recoveryCanvas];
    let canvasIndex = 0;
    const bitmaps: Array<{ close: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal("document", {
      createElement: vi.fn(() => canvases[canvasIndex++]!),
    });
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        const bitmap = { close: vi.fn() };
        bitmaps.push(bitmap);
        return bitmap;
      }),
    );
    vi.spyOn(sharedFrameSampling, "seekVideoFrame").mockImplementation(
      async (_video, requestedTimestamp) => requestedTimestamp,
    );

    const controller = new AbortController();
    const cancellingSampler = new FaceSampler(controller.signal);
    vi.spyOn(cancellingSampler, "getStatus").mockReturnValue("AVAILABLE");
    vi.spyOn(cancellingSampler, "processFrame").mockImplementation(async () => {
      controller.abort();
      const error = new Error("Synthetic cancellation after frame transfer.");
      error.name = "AbortError";
      throw error;
    });

    await expect(
      acquireRppgObservations({
        video: {} as HTMLVideoElement,
        durationSec: 0.2,
        frameWidth: 320,
        frameHeight: 180,
        faceSampler: cancellingSampler,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(bitmaps[0]?.close).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);

    const recoverySampler = new FaceSampler();
    vi.spyOn(recoverySampler, "getStatus").mockReturnValue("AVAILABLE");
    vi.spyOn(recoverySampler, "processFrame").mockImplementation(async (params) => {
      if (params.actualTimestampSec === null) {
        throw new Error("The test fixture expected an actual media timestamp.");
      }
      return faceFrame(params.captureSequence, params.actualTimestampSec);
    });
    const recovered = await acquireRppgObservations({
      video: {} as HTMLVideoElement,
      durationSec: 0.2,
      frameWidth: 320,
      frameHeight: 180,
      faceSampler: recoverySampler,
      signal: undefined,
    });
    expect(recovered.processorStatus).toBe("AVAILABLE");
    expect(bitmaps).toHaveLength(3);
    for (const bitmap of bitmaps) {
      expect(bitmap.close).toHaveBeenCalledOnce();
    }
    expect(recoveryCanvas.width).toBe(0);
    expect(recoveryCanvas.height).toBe(0);
  });

  it("derives spatial summaries from the existing per-frame face observation without another worker pass", async () => {
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn((_left: number, _top: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let offset = 0; offset < data.length; offset += 4) {
          data[offset] = 140;
          data[offset + 1] = 120;
          data[offset + 2] = 110;
          data[offset + 3] = 255;
        }
        return { data };
      }),
    };
    const bitmaps: Array<{ close: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        const bitmap = { close: vi.fn() };
        bitmaps.push(bitmap);
        return bitmap;
      }),
    );
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
    };
    vi.stubGlobal("document", {
      createElement: vi.fn(() => canvas),
    });
    vi.spyOn(sharedFrameSampling, "seekVideoFrame").mockImplementation(
      async (_video, requestedTimestamp) => requestedTimestamp,
    );
    const faceSampler = new FaceSampler();
    vi.spyOn(faceSampler, "getStatus").mockReturnValue("AVAILABLE");
    vi.spyOn(faceSampler, "processFrame").mockImplementation(async (params) => {
      if (params.actualTimestampSec === null) {
        throw new Error("The test fixture expected an actual media timestamp.");
      }
      return faceFrame(params.captureSequence, params.actualTimestampSec);
    });

    const result = await acquireRppgObservations({
      video: {} as HTMLVideoElement,
      durationSec: 0.3,
      frameWidth: 320,
      frameHeight: 180,
      faceSampler,
      signal: undefined,
    });

    expect(faceSampler.processFrame).toHaveBeenCalledTimes(3);
    expect(result.spatialStability.status).toBe("AVAILABLE");
    expect(result.spatialStability.regions.FOREHEAD.candidateFrameCount).toBe(3);
    expect(result.spatialStability.regions.CHEEK.candidateFrameCount).toBe(3);
    expect(result.spatialStability.regions.FOREHEAD.selectedFrameCount).toBe(3);
    expect(context.getImageData).toHaveBeenCalledTimes(6);
    expect(bitmaps).toHaveLength(3);
    for (const bitmap of bitmaps) {
      expect(bitmap.close).toHaveBeenCalledOnce();
    }
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });
});
