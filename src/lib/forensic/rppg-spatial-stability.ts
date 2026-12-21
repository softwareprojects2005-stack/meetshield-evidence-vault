import type { FaceObservation, FaceObservationStatus } from "@/lib/forensic/face-observation";
import {
  RPPG_MAX_FRAME_COUNT,
  RPPG_MIN_VALID_SAMPLE_FRACTION,
  type RppgRegion,
} from "@/lib/forensic/rppg-observation";
import {
  RppgSpatialStabilitySchema,
  type RppgSpatialStability,
} from "@/lib/forensic/rppg-spatial-stability-schema";

export const RPPG_SPATIAL_STABILITY_VERSION = "meetshield-rppg-spatial-stability-v1";

type Rectangle = Pick<RppgRegion, "xmin" | "ymin" | "xmax" | "ymax">;
type RegionKind = RppgRegion["kind"];

type RegionAccumulator = {
  candidateFrameCount: number;
  selectedFrameCount: number;
  consecutivePairCount: number;
  displacementTotal: number;
  maximumConsecutiveDisplacement: number | null;
  maximumCumulativeDisplacement: number | null;
  maximumRelativeSizeChangeFraction: number | null;
  nonOverlappingConsecutiveCount: number;
  nonOverlappingFromInitialCount: number;
  initial: Rectangle | null;
  previous: Rectangle | null;
};

function createRegionAccumulator(): RegionAccumulator {
  return {
    candidateFrameCount: 0,
    selectedFrameCount: 0,
    consecutivePairCount: 0,
    displacementTotal: 0,
    maximumConsecutiveDisplacement: null,
    maximumCumulativeDisplacement: null,
    maximumRelativeSizeChangeFraction: null,
    nonOverlappingConsecutiveCount: 0,
    nonOverlappingFromInitialCount: 0,
    initial: null,
    previous: null,
  };
}

function isValidRectangle(rectangle: Rectangle): boolean {
  return (
    Number.isFinite(rectangle.xmin) &&
    Number.isFinite(rectangle.ymin) &&
    Number.isFinite(rectangle.xmax) &&
    Number.isFinite(rectangle.ymax) &&
    rectangle.xmin >= 0 &&
    rectangle.ymin >= 0 &&
    rectangle.xmax <= 1 &&
    rectangle.ymax <= 1 &&
    rectangle.xmax > rectangle.xmin &&
    rectangle.ymax > rectangle.ymin
  );
}

function diagonal(rectangle: Rectangle): number {
  return Math.hypot(rectangle.xmax - rectangle.xmin, rectangle.ymax - rectangle.ymin);
}

function center(rectangle: Rectangle): [number, number] {
  return [(rectangle.xmin + rectangle.xmax) / 2, (rectangle.ymin + rectangle.ymax) / 2];
}

function displacement(left: Rectangle, right: Rectangle, scale: number): number {
  const [leftX, leftY] = center(left);
  const [rightX, rightY] = center(right);
  return Math.hypot(leftX - rightX, leftY - rightY) / scale;
}

function intersectionOverUnion(left: Rectangle, right: Rectangle): number {
  const width = Math.max(0, Math.min(left.xmax, right.xmax) - Math.max(left.xmin, right.xmin));
  const height = Math.max(0, Math.min(left.ymax, right.ymax) - Math.max(left.ymin, right.ymin));
  const intersection = width * height;
  const leftArea = (left.xmax - left.xmin) * (left.ymax - left.ymin);
  const rightArea = (right.xmax - right.xmin) * (right.ymax - right.ymin);
  const union = leftArea + rightArea - intersection;
  return union <= 0 ? 0 : intersection / union;
}

function createRegionMetrics(
  accumulator: RegionAccumulator,
): RppgSpatialStability["regions"]["CHEEK"] {
  const maximumCumulativeDisplacement =
    accumulator.maximumCumulativeDisplacement === null
      ? null
      : accumulator.maximumCumulativeDisplacement;
  return {
    candidateFrameCount: accumulator.candidateFrameCount,
    selectedFrameCount: accumulator.selectedFrameCount,
    consecutivePairCount: accumulator.consecutivePairCount,
    meanConsecutiveDisplacementRoiDiagonals:
      accumulator.consecutivePairCount === 0
        ? null
        : accumulator.displacementTotal / accumulator.consecutivePairCount,
    maximumConsecutiveDisplacementRoiDiagonals: accumulator.maximumConsecutiveDisplacement,
    maximumCumulativeDisplacementRoiDiagonals: maximumCumulativeDisplacement,
    maximumRelativeSizeChangeFraction: accumulator.maximumRelativeSizeChangeFraction,
    nonOverlappingConsecutiveCount: accumulator.nonOverlappingConsecutiveCount,
    nonOverlappingFromInitialCount: accumulator.nonOverlappingFromInitialCount,
  };
}

export function createUnassessedRppgSpatialStability(
  status: RppgSpatialStability["status"],
  sampleCount = 0,
  limitations: string[] = [],
): RppgSpatialStability {
  const emptyRegion = createRegionMetrics(createRegionAccumulator());
  return RppgSpatialStabilitySchema.parse({
    status,
    sampleCount,
    validSampleCount: 0,
    validSampleFraction: null,
    noFaceCount: 0,
    multipleFaceCount: 0,
    invalidGeometryCount: 0,
    invalidSequenceCount: 0,
    invalidTimestampCount: 0,
    regionSwitchCount: 0,
    regions: { FOREHEAD: emptyRegion, CHEEK: emptyRegion },
    conditions: [
      {
        id: "SPATIAL_SAMPLE_COVERAGE",
        status: "NOT_EVALUATED",
        description: "Spatial sample coverage was not evaluated.",
        observed: null,
      },
      {
        id: "ROI_GEOMETRY",
        status: "NOT_EVALUATED",
        description: "Normalized ROI geometry was not evaluated.",
        observed: null,
      },
      {
        id: "ROI_TEMPORAL_CONTINUITY",
        status: "NOT_EVALUATED",
        description: "ROI overlap across adjacent frames was not evaluated.",
        observed: null,
      },
    ],
    limitations,
  });
}

export class RppgSpatialStabilityAccumulator {
  private sampleCount = 0;
  private validSampleCount = 0;
  private noFaceCount = 0;
  private multipleFaceCount = 0;
  private invalidGeometryCount = 0;
  private invalidSequenceCount = 0;
  private invalidTimestampCount = 0;
  private regionSwitchCount = 0;
  private lastSequence: number | null = null;
  private lastTimestamp: number | null = null;
  private lastSelectedRegion: RegionKind | null = null;
  private forehead = createRegionAccumulator();
  private cheek = createRegionAccumulator();

  recordFrame(params: {
    captureSequence: number;
    timestampSec: number | null;
    faceObservation: FaceObservation | null;
    candidateRegions: readonly RppgRegion[];
    selectedRegion: RegionKind | null;
  }): void {
    if (!Number.isInteger(params.captureSequence) || params.captureSequence < 0) {
      throw new RangeError("Spatial frame capture sequence must be a non-negative integer.");
    }
    if (this.sampleCount >= RPPG_MAX_FRAME_COUNT) {
      throw new RangeError(`Spatial assessment is limited to ${RPPG_MAX_FRAME_COUNT} frames.`);
    }
    this.sampleCount++;

    const previousSequence = this.lastSequence;
    const sequenceValid = previousSequence === null || params.captureSequence > previousSequence;
    const adjacent = previousSequence !== null && params.captureSequence === previousSequence + 1;
    const timestampValid =
      params.timestampSec !== null &&
      Number.isFinite(params.timestampSec) &&
      params.timestampSec >= 0 &&
      (this.lastTimestamp === null || params.timestampSec > this.lastTimestamp);
    if (sequenceValid) this.lastSequence = params.captureSequence;
    else this.invalidSequenceCount++;
    if (timestampValid) {
      this.lastTimestamp = params.timestampSec;
    } else {
      this.invalidTimestampCount++;
    }

    if (!adjacent || !timestampValid || !sequenceValid) this.resetContinuity();

    const status: FaceObservationStatus | null = params.faceObservation?.status ?? null;
    if (
      params.faceObservation &&
      params.faceObservation.captureSequence !== params.captureSequence
    ) {
      this.invalidSequenceCount++;
      this.resetContinuity();
      return;
    }
    if (
      timestampValid &&
      params.faceObservation &&
      params.faceObservation.actualTimestampSec !== params.timestampSec
    ) {
      this.invalidTimestampCount++;
      this.resetContinuity();
      return;
    }
    if (status === "INVALID_TIMESTAMP") {
      if (timestampValid) this.invalidTimestampCount++;
      this.resetContinuity();
      return;
    }
    if (!sequenceValid || !timestampValid) {
      this.resetContinuity();
      return;
    }
    if (status === "NO_FACE") {
      this.noFaceCount++;
      this.resetContinuity();
      return;
    }
    if (status === "MULTIPLE_FACES") {
      this.multipleFaceCount++;
      this.resetContinuity();
      return;
    }
    if (status !== "FACE_AVAILABLE") {
      this.invalidGeometryCount++;
      this.resetContinuity();
      return;
    }

    const face = params.faceObservation?.faces[0];
    const candidateMap = new Map(params.candidateRegions.map((region) => [region.kind, region]));
    const forehead = candidateMap.get("FOREHEAD");
    const cheek = candidateMap.get("CHEEK");
    if (!face || face.geometricPlausibility !== "AVAILABLE" || face.landmarkCoverage <= 0) {
      this.invalidGeometryCount++;
      this.resetContinuity();
      return;
    }

    const validForehead = forehead && isValidRectangle(forehead) ? forehead : null;
    const validCheek = cheek && isValidRectangle(cheek) ? cheek : null;
    if (!validForehead && !validCheek) {
      this.invalidGeometryCount++;
      this.resetContinuity();
      return;
    }

    this.validSampleCount++;
    if (validForehead) {
      this.addRegion(this.forehead, validForehead, "FOREHEAD", params.selectedRegion, adjacent);
    } else {
      this.forehead.previous = null;
    }
    if (validCheek) {
      this.addRegion(this.cheek, validCheek, "CHEEK", params.selectedRegion, adjacent);
    } else {
      this.cheek.previous = null;
    }
    if (
      adjacent &&
      timestampValid &&
      this.lastSelectedRegion !== null &&
      params.selectedRegion !== null &&
      this.lastSelectedRegion !== params.selectedRegion
    ) {
      this.regionSwitchCount++;
    }
    this.lastSelectedRegion = params.selectedRegion;
  }

  finish(
    processorStatus: "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED",
  ): RppgSpatialStability {
    const sampleFraction = this.sampleCount === 0 ? null : this.validSampleCount / this.sampleCount;
    if (processorStatus !== "AVAILABLE") {
      const status =
        processorStatus === "CANCELLED"
          ? "CANCELLED"
          : processorStatus === "FAILED"
            ? "FAILED"
            : "PROCESSING_UNAVAILABLE";
      const result = createUnassessedRppgSpatialStability(status, this.sampleCount, [
        "Spatial assessment did not complete; partial geometry summaries were discarded.",
      ]);
      this.clear();
      return result;
    }

    const forehead = createRegionMetrics(this.forehead);
    const cheek = createRegionMetrics(this.cheek);
    const consecutivePairs = forehead.consecutivePairCount + cheek.consecutivePairCount;
    const nonOverlappingPairs =
      forehead.nonOverlappingConsecutiveCount + cheek.nonOverlappingConsecutiveCount;
    const coveragePassed =
      sampleFraction !== null && sampleFraction >= RPPG_MIN_VALID_SAMPLE_FRACTION;
    const geometryAvailable = this.validSampleCount > 0;
    const continuityPassed = consecutivePairs > 0 && nonOverlappingPairs === 0;
    const failed = !coveragePassed || nonOverlappingPairs > 0;
    const limited =
      this.validSampleCount < this.sampleCount ||
      forehead.candidateFrameCount < this.validSampleCount ||
      cheek.candidateFrameCount < this.validSampleCount ||
      this.regionSwitchCount > 0 ||
      consecutivePairs === 0;
    const status: RppgSpatialStability["status"] =
      !geometryAvailable || failed
        ? "INSUFFICIENT_QUALITY"
        : limited
          ? "AVAILABLE_WITH_LIMITATIONS"
          : "AVAILABLE";
    const conditions: RppgSpatialStability["conditions"] = [
      {
        id: "SPATIAL_SAMPLE_COVERAGE",
        status:
          this.sampleCount === 0
            ? "FAIL"
            : sampleFraction === null
              ? "NOT_EVALUATED"
              : coveragePassed
                ? "PASS"
                : "FAIL",
        description: `At least ${RPPG_MIN_VALID_SAMPLE_FRACTION * 100}% of attempted frames have valid normalized face/ROI geometry.`,
        observed:
          this.sampleCount === 0
            ? "No frames were available for spatial assessment."
            : sampleFraction === null
              ? null
              : `${this.validSampleCount}/${this.sampleCount} frames (${(sampleFraction * 100).toFixed(1)}%)`,
      },
      {
        id: "ROI_GEOMETRY",
        status: geometryAvailable ? "PASS" : this.sampleCount === 0 ? "NOT_EVALUATED" : "FAIL",
        description:
          "At least one existing candidate ROI has valid normalized geometry; per-region counts disclose unavailable candidates.",
        observed: geometryAvailable
          ? `forehead ${forehead.candidateFrameCount}; cheek ${cheek.candidateFrameCount} candidate frames`
          : null,
      },
      {
        id: "ROI_TEMPORAL_CONTINUITY",
        status: consecutivePairs === 0 ? "NOT_EVALUATED" : continuityPassed ? "PASS" : "FAIL",
        description: "Candidate ROI rectangles overlap between adjacent valid acquisition frames.",
        observed:
          consecutivePairs === 0
            ? null
            : `${nonOverlappingPairs}/${consecutivePairs} adjacent ROI pairs did not overlap`,
      },
    ];
    const limitations = [
      "Displacement is descriptive normalized ROI geometry; it does not identify whether movement came from the subject, camera, framing, or another cause.",
      "The face worker exposes a normalized face bounding box, not raw landmark tracks; forehead and cheek regions are existing face-box-derived candidates, not independently tracked anatomical regions.",
      "No coordinates, landmarks, per-frame face observations, or media are retained in this summary.",
      ...(limited
        ? ["Spatial coverage or ROI contributions were incomplete or changed during acquisition."]
        : []),
      ...(nonOverlappingPairs > 0
        ? [
            "At least one adjacent ROI pair had no geometric overlap; spectral interpretation must abstain.",
          ]
        : []),
    ];
    const result = RppgSpatialStabilitySchema.parse({
      status,
      sampleCount: this.sampleCount,
      validSampleCount: this.validSampleCount,
      validSampleFraction: sampleFraction,
      noFaceCount: this.noFaceCount,
      multipleFaceCount: this.multipleFaceCount,
      invalidGeometryCount: this.invalidGeometryCount,
      invalidSequenceCount: this.invalidSequenceCount,
      invalidTimestampCount: this.invalidTimestampCount,
      regionSwitchCount: this.regionSwitchCount,
      regions: { FOREHEAD: forehead, CHEEK: cheek },
      conditions,
      limitations,
    });
    this.clear();
    return result;
  }

  clear(): void {
    this.sampleCount = 0;
    this.validSampleCount = 0;
    this.noFaceCount = 0;
    this.multipleFaceCount = 0;
    this.invalidGeometryCount = 0;
    this.invalidSequenceCount = 0;
    this.invalidTimestampCount = 0;
    this.regionSwitchCount = 0;
    this.lastSequence = null;
    this.lastTimestamp = null;
    this.lastSelectedRegion = null;
    this.forehead = createRegionAccumulator();
    this.cheek = createRegionAccumulator();
  }

  private addRegion(
    accumulator: RegionAccumulator,
    current: Rectangle,
    kind: RegionKind,
    selectedRegion: RegionKind | null,
    adjacent: boolean,
  ): void {
    accumulator.candidateFrameCount++;
    if (selectedRegion === kind) accumulator.selectedFrameCount++;
    if (!accumulator.initial) accumulator.initial = current;
    if (accumulator.initial) {
      const baseDiagonal = diagonal(accumulator.initial);
      if (baseDiagonal > 0) {
        const fromInitial = displacement(accumulator.initial, current, baseDiagonal);
        accumulator.maximumCumulativeDisplacement =
          accumulator.maximumCumulativeDisplacement === null
            ? fromInitial
            : Math.max(accumulator.maximumCumulativeDisplacement, fromInitial);
      }
      if (intersectionOverUnion(accumulator.initial, current) === 0) {
        accumulator.nonOverlappingFromInitialCount++;
      }
    }
    if (accumulator.previous && adjacent) {
      const previous = accumulator.previous;
      const previousDiagonal = diagonal(previous);
      if (previousDiagonal > 0) {
        const step = displacement(previous, current, previousDiagonal);
        accumulator.displacementTotal += step;
        accumulator.consecutivePairCount++;
        accumulator.maximumConsecutiveDisplacement =
          accumulator.maximumConsecutiveDisplacement === null
            ? step
            : Math.max(accumulator.maximumConsecutiveDisplacement, step);
        if (intersectionOverUnion(previous, current) === 0) {
          accumulator.nonOverlappingConsecutiveCount++;
        }
      }
      const previousWidth = previous.xmax - previous.xmin;
      const previousHeight = previous.ymax - previous.ymin;
      const currentWidth = current.xmax - current.xmin;
      const currentHeight = current.ymax - current.ymin;
      const sizeChange = Math.max(
        Math.abs(currentWidth / previousWidth - 1),
        Math.abs(currentHeight / previousHeight - 1),
      );
      accumulator.maximumRelativeSizeChangeFraction =
        accumulator.maximumRelativeSizeChangeFraction === null
          ? sizeChange
          : Math.max(accumulator.maximumRelativeSizeChangeFraction, sizeChange);
    }
    accumulator.previous = current;
  }

  private resetContinuity(): void {
    this.forehead.previous = null;
    this.cheek.previous = null;
    this.lastSelectedRegion = null;
  }
}
