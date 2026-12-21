import { describe, expect, it } from "vitest";

import { createRppgProcessingEvidenceBundle } from "@/lib/forensic/rppg-processing-evidence-adapter";
import {
  RPPG_MIN_EFFECTIVE_RATE_HZ,
  processRppgObservations,
  type RppgProcessingResult,
} from "@/lib/forensic/rppg-processing";
import { getRppgCandidateRegions } from "@/lib/forensic/rppg-observation";
import type { RppgChannelObservation } from "@/lib/forensic/rppg-observation";
import { FaceObservationSchema } from "@/lib/forensic/face-observation";
import { RppgSpatialStabilityAccumulator } from "@/lib/forensic/rppg-spatial-stability";

function sinusoidObservations(params: {
  durationSec: number;
  rateHz: number;
  frequencyHz: number;
  amplitude?: number;
  noise?: number;
  seedOffset?: number;
}): RppgChannelObservation[] {
  const count = Math.max(2, Math.floor(params.durationSec * params.rateHz) + 1);
  return Array.from({ length: count }, (_, index) => {
    const timestamp = index / params.rateHz;
    const phase = 2 * Math.PI * params.frequencyHz * timestamp;
    const amplitude = params.amplitude ?? 2;
    const noise =
      params.noise === undefined
        ? 0
        : Math.sin((index + (params.seedOffset ?? 0)) * 12.9898) * params.noise;
    return {
      captureSequence: index,
      requestedTimestampSec: timestamp,
      actualTimestampSec: timestamp,
      redMean: 120,
      greenMean: 120 + amplitude * Math.sin(phase) + noise,
      blueMean: 120,
      usablePixelFraction: 0.8,
      luminanceMean: 120,
      saturationMean: 0.25,
      clippedPixelFraction: 0.01,
      roiKind: "FOREHEAD",
      valid: true,
      reason: null,
    };
  });
}

function noisySinusoidObservations(seed: number, noiseAmplitude: number): RppgChannelObservation[] {
  let state = seed >>> 0;
  return sinusoidObservations({
    durationSec: 12,
    rateHz: 10,
    frequencyHz: 1,
  }).map((observation) => {
    state = (1664525 * state + 1013904223) >>> 0;
    const noise = (state / 0x100000000 - 0.5) * 2 * noiseAmplitude;
    return {
      ...observation,
      greenMean: (observation.greenMean ?? 120) + noise,
    };
  });
}

describe("rPPG temporal signal processing", () => {
  it("recovers a known 1 Hz sinusoid with an engineering tolerance", () => {
    const observations = sinusoidObservations({
      durationSec: 12,
      rateHz: 10,
      frequencyHz: 1,
    });

    const result = processRppgObservations({ observations, processorStatus: "AVAILABLE" });

    expect(result.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(result.effectiveInputRateHz).toBeCloseTo(10, 2);
    expect(result.dominantFrequencyHz).not.toBeNull();
    expect(Math.abs((result.dominantFrequencyHz ?? 0) - 1)).toBeLessThanOrEqual(
      (result.frequencyResolutionHz ?? 1) + 0.001,
    );
    expect(
      result.qualityConditions.find((condition) => condition.id === "MOTION_ASSESSMENT"),
    ).toMatchObject({ status: "NOT_EVALUATED" });
    expect(result.limitations.join(" ")).toContain("No real-world physiological accuracy");
  });

  it("abstains before FFT when a strong RGB signal has non-overlapping spatial ROIs", () => {
    const accumulator = new RppgSpatialStabilityAccumulator();
    for (const [captureSequence, timestampSec, xmin, xmax] of [
      [0, 0, 0.1, 0.5],
      [1, 0.1, 0.7, 0.99],
    ] as const) {
      const faceObservation = FaceObservationSchema.parse({
        schemaVersion: "meetshield-face-sampler-v1",
        observationId: `spatial-${captureSequence}`,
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
            xmin,
            ymin: 0.15,
            xmax,
            ymax: 0.85,
            landmarkCount: 478,
            landmarkCoverage: 1,
            geometricPlausibility: "AVAILABLE",
            faceSizeRatio: (xmax - xmin) * 0.7,
          },
        ],
        failureReason: null,
      });
      accumulator.recordFrame({
        captureSequence,
        timestampSec,
        faceObservation,
        candidateRegions: getRppgCandidateRegions(faceObservation.faces[0]!, 320, 180),
        selectedRegion: "FOREHEAD",
      });
    }

    const spatialStability = accumulator.finish("AVAILABLE");
    const result = processRppgObservations({
      observations: sinusoidObservations({
        durationSec: 12,
        rateHz: 10,
        frequencyHz: 1,
      }),
      processorStatus: "AVAILABLE",
      spatialStability,
    });

    expect(spatialStability.status).toBe("INSUFFICIENT_QUALITY");
    expect(result.status).toBe("INSUFFICIENT_QUALITY");
    expect(result.spectrum).toEqual([]);
    expect(result.dominantFrequencyHz).toBeNull();
    expect(
      result.qualityConditions.find((condition) => condition.id === "SPATIAL_STABILITY"),
    ).toMatchObject({ status: "FAIL" });
    expect(
      result.qualityConditions.find((condition) => condition.id === "MOTION_ASSESSMENT"),
    ).toMatchObject({ status: "NOT_EVALUATED" });
  });

  it("recovers a seeded known component under moderate channel noise", () => {
    const result = processRppgObservations({
      observations: noisySinusoidObservations(0x5eed, 0.6),
      processorStatus: "AVAILABLE",
    });

    expect(result.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(result.dominantFrequencyHz).toBeCloseTo(1, 1);
    expect(result.spectrum.length).toBeGreaterThan(0);
    expect(result.limitations.some((line) => line.includes("Cross-check CHROM peak:"))).toBe(true);
  });

  it("recovers a two-component engineering signal dominant component", () => {
    const base = sinusoidObservations({
      durationSec: 12,
      rateHz: 10,
      frequencyHz: 1,
      amplitude: 2,
    });
    const observations = base.map((observation, index) => ({
      ...observation,
      greenMean:
        observation.greenMean === null
          ? null
          : (observation.greenMean ?? 120) +
            0.8 * Math.sin(2 * Math.PI * 1.5 * (observation.actualTimestampSec ?? 0)),
    }));
    const result = processRppgObservations({ observations, processorStatus: "AVAILABLE" });

    expect(result.status).not.toBe("UNSUPPORTED_SAMPLING");
    expect(result.dominantFrequencyHz).not.toBeNull();
    expect(result.dominantFrequencyHz).toBeCloseTo(1, 1);
    expect(result.spectrum.length).toBeGreaterThan(0);
  });

  it("rejects sampling below the required 6 Hz engineering floor", () => {
    const observations = sinusoidObservations({
      durationSec: 12,
      rateHz: RPPG_MIN_EFFECTIVE_RATE_HZ - 1,
      frequencyHz: 1,
    });
    const result = processRppgObservations({ observations, processorStatus: "AVAILABLE" });

    expect(result.status).toBe("UNSUPPORTED_SAMPLING");
    expect(result.processedSignal).toEqual([]);
    expect(result.spectrum).toEqual([]);
  });

  it("rejects duplicate and out-of-order valid timestamps without sorting them", () => {
    const source = sinusoidObservations({
      durationSec: 12,
      rateHz: 10,
      frequencyHz: 1,
    });
    const duplicate = source.map((observation, index) =>
      index === 61 ? { ...observation, actualTimestampSec: 6 } : observation,
    );
    const regression = source.map((observation, index) =>
      index === 61 ? { ...observation, actualTimestampSec: 5.9 } : observation,
    );
    const reversed = [...source].reverse();

    for (const observations of [duplicate, regression]) {
      const result = processRppgObservations({ observations, processorStatus: "AVAILABLE" });
      expect(result.status).toBe("UNSUPPORTED_SAMPLING");
      expect(result.processedSignal).toEqual([]);
      expect(result.spectrum).toEqual([]);
      expect(
        result.qualityConditions.find((condition) => condition.id === "TEMPORAL_VALIDITY"),
      ).toMatchObject({ status: "FAIL" });
      expect(result.limitations[0]).toContain("duplicate or out-of-order");
    }

    const reverseResult = processRppgObservations({
      observations: reversed,
      processorStatus: "AVAILABLE",
    });
    expect(reverseResult.status).toBe("UNSUPPORTED_SAMPLING");
    expect(reverseResult.maximumObservedGapSec).toBeNull();
    expect(reverseResult.spectrum).toEqual([]);
  });

  it("allows a single missing observation but abstains across a large interpolation gap", () => {
    const source = sinusoidObservations({
      durationSec: 12,
      rateHz: 10,
      frequencyHz: 1,
    });
    const missingOne = source.map((observation, index) =>
      index === 60
        ? {
            ...observation,
            actualTimestampSec: null,
            redMean: null,
            greenMean: null,
            blueMean: null,
            valid: false,
            reason: "Synthetic missing observation.",
          }
        : observation,
    );
    const supported = processRppgObservations({
      observations: missingOne,
      processorStatus: "AVAILABLE",
    });
    expect(supported.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(supported.maximumObservedGapSec).toBeCloseTo(0.2, 5);
    expect(supported.inputSampleCount).toBe(source.length);
    expect(supported.resampledSampleCount).toBeGreaterThan(0);

    const missingRun = source.map((observation, index) =>
      index >= 60 && index <= 63
        ? {
            ...observation,
            actualTimestampSec: null,
            redMean: null,
            greenMean: null,
            blueMean: null,
            valid: false,
            reason: "Synthetic timestamp gap.",
          }
        : observation,
    );
    const abstained = processRppgObservations({
      observations: missingRun,
      processorStatus: "AVAILABLE",
    });
    expect(abstained.status).toBe("UNSUPPORTED_SAMPLING");
    expect(abstained.maximumObservedGapSec).toBeCloseTo(0.5, 5);
    expect(abstained.spectrum).toEqual([]);
    expect(
      abstained.qualityConditions.find((condition) => condition.id === "INTERPOLATION_GAPS"),
    ).toMatchObject({ status: "FAIL" });
    expect(abstained.limitations.join(" ")).toContain("gap above");
  });

  it("rejects ROI records marked valid when exposure or clipping violates acquisition screens", () => {
    const clean = sinusoidObservations({
      durationSec: 12,
      rateHz: 10,
      frequencyHz: 1,
    });
    for (const overrides of [
      { clippedPixelFraction: 0.1 },
      { luminanceMean: 240 },
      { usablePixelFraction: 0.4 },
    ]) {
      const observations = clean.map((observation, index) =>
        index === 30 ? { ...observation, ...overrides } : observation,
      );
      const result = processRppgObservations({ observations, processorStatus: "AVAILABLE" });
      expect(result.status).toBe("INSUFFICIENT_QUALITY");
      expect(result.spectrum).toEqual([]);
      expect(
        result.qualityConditions.find((condition) => condition.id === "ROI_INTEGRITY"),
      ).toMatchObject({ status: "FAIL" });
    }
  });

  it("abstains when an abrupt luminance step is a robust outlier", () => {
    const observations = sinusoidObservations({
      durationSec: 12,
      rateHz: 10,
      frequencyHz: 1,
    }).map((observation) => {
      if ((observation.actualTimestampSec ?? 0) < 6) return observation;
      return {
        ...observation,
        redMean: (observation.redMean ?? 0) + 15,
        greenMean: (observation.greenMean ?? 0) + 15,
        blueMean: (observation.blueMean ?? 0) + 15,
        luminanceMean: (observation.luminanceMean ?? 0) + 15,
      };
    });
    const result = processRppgObservations({ observations, processorStatus: "AVAILABLE" });

    expect(result.status).toBe("INSUFFICIENT_QUALITY");
    expect(result.dominantFrequencyHz).toBeNull();
    expect(result.spectrum).toEqual([]);
    expect(
      result.qualityConditions.find((condition) => condition.id === "ILLUMINATION_STABILITY"),
    ).toMatchObject({ status: "FAIL" });
    expect(result.limitations.join(" ")).toContain("luminance step");
  });

  it("retains frequency recovery during gradual brightness drift after linear detrending", () => {
    const observations = sinusoidObservations({
      durationSec: 12,
      rateHz: 10,
      frequencyHz: 1,
    }).map((observation) => ({
      ...observation,
      redMean: (observation.redMean ?? 0) + 3 * (observation.actualTimestampSec ?? 0),
      greenMean: (observation.greenMean ?? 0) + 3 * (observation.actualTimestampSec ?? 0),
      blueMean: (observation.blueMean ?? 0) + 3 * (observation.actualTimestampSec ?? 0),
      luminanceMean: 80 + 3 * (observation.actualTimestampSec ?? 0),
    }));
    const result = processRppgObservations({ observations, processorStatus: "AVAILABLE" });

    expect(result.status).toBe("AVAILABLE_WITH_LIMITATIONS");
    expect(result.dominantFrequencyHz).toBeCloseTo(1, 1);
    expect(
      result.qualityConditions.find((condition) => condition.id === "ILLUMINATION_STABILITY"),
    ).toMatchObject({ status: "PASS" });
  });

  it("marks insufficient duration explicitly", () => {
    const result = processRppgObservations({
      observations: sinusoidObservations({
        durationSec: 4,
        rateHz: 10,
        frequencyHz: 1,
      }),
      processorStatus: "AVAILABLE",
    });
    expect(result.status).toBe("INSUFFICIENT_DURATION");
  });

  it("abstains for flat, unavailable and cancelled signals", () => {
    const flat = sinusoidObservations({
      durationSec: 12,
      rateHz: 10,
      frequencyHz: 1,
    }).map((observation) => ({
      ...observation,
      greenMean: 120,
      redMean: 120,
      blueMean: 120,
    }));
    expect(
      processRppgObservations({ observations: flat, processorStatus: "AVAILABLE" }).status,
    ).toBe("INSUFFICIENT_QUALITY");
    expect(
      processRppgObservations({ observations: [], processorStatus: "UNAVAILABLE" }).status,
    ).toBe("PROCESSING_UNAVAILABLE");
    expect(
      processRppgObservations({
        observations: [],
        processorStatus: "AVAILABLE",
        cancelled: true,
      }).status,
    ).toBe("CANCELLED");
    const failed = processRppgObservations({
      observations: [],
      processorStatus: "FAILED",
    });
    expect(failed.status).toBe("FAILED");
    expect(failed.limitations.join(" ")).toContain("processor failed");
  });

  it("maps processing metrics into the versioned RPPG evidence bundle", () => {
    const result = processRppgObservations({
      observations: sinusoidObservations({
        durationSec: 12,
        rateHz: 10,
        frequencyHz: 1,
      }),
      processorStatus: "AVAILABLE",
    });
    const bundle = createRppgProcessingEvidenceBundle(result);

    expect(bundle.evidence.every((record) => record.branch === "RPPG")).toBe(true);
    expect(bundle.evidence.some((record) => record.category === "rppg_temporal_processing")).toBe(
      true,
    );
    expect(
      bundle.evidence.some((record) => record.measurement.metric === "rppg_maximum_observed_gap"),
    ).toBe(true);
    expect(bundle.ruleTraces[0]?.ruleId).toBe("meetshield-rppg-processing-gates-v1");
    expect(bundle.evidence[0]).toMatchObject({
      status: "INCONCLUSIVE",
      quality: { status: "LIMITED" },
    });
    expect(bundle.ruleTraces[0]).toMatchObject({
      outcome: "INCONCLUSIVE",
      conditions: [{ evaluation: "UNKNOWN" }],
    });
  });
});
