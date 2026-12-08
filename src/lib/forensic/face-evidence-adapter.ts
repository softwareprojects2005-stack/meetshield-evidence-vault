import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceRecordSchema,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";
import {
  FACE_MODEL_VERSION,
  FACE_SAMPLING_CONFIG_VERSION,
  FACE_SAMPLING_ENGINE_VERSION,
  type FaceSamplingResult,
} from "@/lib/forensic/face-observation";

function evidenceStatusFromQuality(
  qualityStatus: FaceSamplingResult["quality"]["status"],
): "AVAILABLE" | "UNAVAILABLE" | "INSUFFICIENT_QUALITY" | "INCONCLUSIVE" {
  if (qualityStatus === "AVAILABLE") return "AVAILABLE";
  if (qualityStatus === "UNAVAILABLE") return "UNAVAILABLE";
  if (qualityStatus === "INSUFFICIENT_QUALITY") return "INSUFFICIENT_QUALITY";
  return "INCONCLUSIVE";
}

export function adaptFaceSamplingToEvidence(result: FaceSamplingResult): EvidenceRecord[] {
  const status = evidenceStatusFromQuality(result.quality.status);
  const qualityStatus =
    result.quality.status === "AVAILABLE"
      ? "PASS"
      : result.quality.status === "UNAVAILABLE"
        ? "UNASSESSED"
        : "FAIL";
  const qualityConditions = result.quality.conditions.map((condition) => ({
    id: condition.id,
    status: condition.status,
    description: condition.description,
    observed: condition.observed,
  }));
  const baseTimeBase = {
    stream: "VIDEO" as const,
    clockId: "video-html-media-timeline",
    origin: "HTML_MEDIA_TIMELINE" as const,
    description: "HTML video element timeline; requested and post-seek timestamps are preserved.",
  };
  const timestamps = result.observations
    .map((observation) => observation.actualTimestampSec)
    .filter((timestamp): timestamp is number => timestamp !== null);
  const startSec = timestamps.length === 0 ? null : Math.min(...timestamps);
  const endSec = timestamps.length === 0 ? null : Math.max(...timestamps);

  const measurements = [
    ["face_sample_coverage_fraction", result.quality.successfulSampleFraction, "fraction"],
    ["face_visible_sample_fraction", result.quality.faceVisibleSampleFraction, "fraction"],
    [
      "landmark_available_sample_fraction",
      result.quality.landmarkAvailableSampleFraction,
      "fraction",
    ],
    ["valid_face_geometry_fraction", result.quality.validFaceGeometryFraction, "fraction"],
    ["multiple_face_sample_fraction", result.quality.multipleFaceSampleFraction, "fraction"],
    ["sampling_gap_count", result.quality.timestampGapCount, "count"],
    ["face_size_ratio", result.quality.faceSizeRatio, "normalized_area_fraction"],
  ] as const;

  return measurements.map(([metric, value, unit], index) => {
    const available = status === "AVAILABLE" && value !== null;
    const evidenceStatus = available
      ? "AVAILABLE"
      : status === "UNAVAILABLE"
        ? "UNAVAILABLE"
        : status;
    const recordStatus =
      evidenceStatus === "AVAILABLE"
        ? "AVAILABLE"
        : evidenceStatus === "UNAVAILABLE"
          ? "UNAVAILABLE"
          : evidenceStatus;

    const sourceInterval =
      startSec === null || endSec === null
        ? null
        : {
            timeBase: baseTimeBase,
            startSec,
            endSec,
          };

    return EvidenceRecordSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      id: `face-quality-${String(index + 1).padStart(3, "0")}`,
      branch: "MEDIA_QUALITY",
      category: "face_sampling_quality",
      status: recordStatus,
      measurement: {
        metric,
        value: recordStatus === "UNAVAILABLE" ? null : value,
        unit,
      },
      sourceInterval,
      quality: {
        status: qualityStatus,
        conditions: qualityConditions,
        summary:
          result.quality.status === "AVAILABLE"
            ? "Face-sampling quality observations passed the provisional local checks."
            : "Face-sampling quality did not produce fully available evidence.",
      },
      uncertainty: {
        kind: "NOT_QUANTIFIED",
        lowerBound: null,
        upperBound: null,
        unit: null,
        intervalCoverage: null,
        explanation: "No independent empirical uncertainty estimate is available.",
      },
      method: {
        id: "google-mediapipe-face-landmarker",
        version: FACE_MODEL_VERSION,
        evaluationStatus: "EXPERIMENTAL",
        evaluationReference: null,
      },
      engine: {
        id: "meetshield-face-sampler",
        version: FACE_SAMPLING_ENGINE_VERSION,
      },
      preprocessing: {
        id: "bounded-face-frame-sampling",
        version: FACE_SAMPLING_CONFIG_VERSION,
        configuration: {
          maxWidth: 640,
          maxHeight: 360,
          sampleCount: result.observations.length,
        },
      },
      explanation: {
        templateId: "face.quality.unsupported.v1",
        summary: "Face sampling provides technical quality observations only.",
        limitations: [
          "Face presence is not identity.",
          "Face quality observations are not evidence of manipulation.",
          "Provisional thresholds have not been independently evaluated.",
        ],
      },
    });
  });
}
