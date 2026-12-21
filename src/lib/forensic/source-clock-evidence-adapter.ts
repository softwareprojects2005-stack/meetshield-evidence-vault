import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  type EvidenceBundle,
} from "./evidence-schema.ts";
import {
  addRational,
  rationalToSeconds,
  subtractRational,
  type SynchronizationAlignment,
} from "./source-clock.ts";

export const SOURCE_CLOCK_ENGINE_VERSION = "meetshield-source-clock-v1";
export const SOURCE_CLOCK_METHOD_VERSION = "meetshield-source-clock-eligibility-v1";

export function createSynchronizationEvidenceBundle(
  alignment: SynchronizationAlignment,
): EvidenceBundle {
  const available = alignment.outcome === "AVAILABLE";
  const offsetSec = available && alignment.offset ? rationalToSeconds(alignment.offset) : null;
  const uncertaintySec =
    available && alignment.uncertainty ? rationalToSeconds(alignment.uncertainty) : null;
  const uncertaintyLowerSec =
    available && alignment.offset && alignment.uncertainty
      ? rationalToSeconds(subtractRational(alignment.offset, alignment.uncertainty))
      : null;
  const uncertaintyUpperSec =
    available && alignment.offset && alignment.uncertainty
      ? rationalToSeconds(addRational(alignment.offset, alignment.uncertainty))
      : null;
  const overlapStartSec = alignment.overlap ? rationalToSeconds(alignment.overlap.start) : null;
  const overlapEndSec = alignment.overlap ? rationalToSeconds(alignment.overlap.end) : null;
  const overlapIsSchemaNonnegative =
    overlapStartSec !== null &&
    overlapEndSec !== null &&
    overlapStartSec >= 0 &&
    overlapEndSec >= 0;
  const recordId = "av-synchronization-eligibility";

  const qualityConditions = [
    {
      id: "SOURCE_MEDIA_ID",
      status: available
        ? ("PASS" as const)
        : alignment.outcome === "INCOMPATIBLE_CLOCK_DOMAINS"
          ? ("FAIL" as const)
          : ("NOT_EVALUATED" as const),
      description: "Audio and video mappings refer to the same source-media integrity identifier.",
      observed:
        alignment.audioMappingId && alignment.videoMappingId
          ? "Both mappings belong to one analysis request."
          : null,
    },
    {
      id: "COMMON_SOURCE_ORIGIN",
      status: alignment.commonOriginId ? ("PASS" as const) : ("FAIL" as const),
      description: "Both timelines expose a verified mapping to the same source origin.",
      observed: alignment.commonOriginId,
    },
    {
      id: "TIMESTAMP_COVERAGE",
      status:
        alignment.outcome === "AVAILABLE"
          ? ("PASS" as const)
          : alignment.outcome === "INSUFFICIENT_TIMESTAMP_COVERAGE" ||
              alignment.outcome === "INCOMPLETE_STREAM_COVERAGE"
            ? ("FAIL" as const)
            : ("NOT_EVALUATED" as const),
      description: "Both timelines provide complete, finite, monotonic coverage.",
      observed: alignment.overlap
        ? `Overlap: ${rationalToSeconds(alignment.overlap.start).toFixed(6)}-${rationalToSeconds(alignment.overlap.end).toFixed(6)} seconds`
        : null,
    },
    {
      id: "PACKET_DISCONTINUITIES",
      status: alignment.gapsPreserved
        ? alignment.outcome === "PACKET_GAPS"
          ? ("FAIL" as const)
          : ("PASS" as const)
        : alignment.outcome === "PACKET_GAPS"
          ? ("FAIL" as const)
          : ("NOT_EVALUATED" as const),
      description:
        "Packet gaps and stream discontinuities are either absent or explicitly preserved.",
      observed:
        alignment.outcome === "PACKET_GAPS"
          ? "Unresolved gaps or discontinuities were preserved as an abstention."
          : alignment.outcome === "AVAILABLE"
            ? "No unresolved gaps or discontinuities were detected."
            : null,
    },
  ];

  const qualityStatus = available
    ? "PASS"
    : alignment.outcome === "INVALID_TIMESTAMP" ||
        alignment.outcome === "NON_MONOTONIC_TIMESTAMPS" ||
        alignment.outcome === "PACKET_GAPS" ||
        alignment.outcome === "INCOMPLETE_STREAM_COVERAGE" ||
        alignment.outcome === "INSUFFICIENT_TIMESTAMP_COVERAGE"
      ? "FAIL"
      : "UNASSESSED";

  const evidence = EvidenceBundleSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    evidence: [
      {
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        id: recordId,
        branch: "AUDIO_VIDEO_SYNCHRONIZATION",
        category: "source_clock_alignment",
        status: available ? "AVAILABLE" : "UNAVAILABLE",
        measurement: {
          metric: "common_clock_offset",
          value: offsetSec,
          unit: "seconds",
        },
        sourceInterval:
          alignment.overlap && overlapIsSchemaNonnegative
            ? {
                timeBase: {
                  stream:
                    alignment.commonOrigin === "CONTAINER_PRESENTATION"
                      ? ("CONTAINER" as const)
                      : alignment.commonOrigin === "HTML_MEDIA_TIMELINE"
                        ? ("VIDEO" as const)
                        : ("UNKNOWN" as const),
                  clockId: alignment.commonOriginId ?? "unknown-common-origin",
                  origin: alignment.commonOrigin ?? ("UNSPECIFIED" as const),
                  description: "Verified common source clock; no unverified zero fallback.",
                },
                startSec: overlapStartSec!,
                endSec: overlapEndSec!,
              }
            : null,
        quality: {
          status: qualityStatus,
          conditions:
            qualityStatus === "UNASSESSED"
              ? qualityConditions.map((condition) => ({
                  ...condition,
                  status: "NOT_EVALUATED" as const,
                  observed: null,
                }))
              : qualityConditions,
          summary: available
            ? "Verified common-origin, complete audio/video coverage passed eligibility checks."
            : `Synchronization is unavailable: ${alignment.reason}`,
        },
        uncertainty: {
          kind: uncertaintySec === null ? "NOT_QUANTIFIED" : "INTERVAL",
          lowerBound: uncertaintyLowerSec,
          upperBound: uncertaintyUpperSec,
          unit: uncertaintySec === null ? null : "seconds",
          intervalCoverage: null,
          explanation:
            uncertaintySec === null
              ? "No alignment offset or empirical uncertainty was produced."
              : "The interval combines recorded mapping uncertainty; it is not a confidence score.",
        },
        method: {
          id: "meetshield-source-clock-eligibility",
          version: SOURCE_CLOCK_METHOD_VERSION,
          evaluationStatus: "EXPERIMENTAL",
          evaluationReference: null,
        },
        engine: {
          id: "meetshield-source-clock",
          version: SOURCE_CLOCK_ENGINE_VERSION,
        },
        preprocessing: {
          id: "rational-source-clock-mapping",
          version: "meetshield-rational-timestamp-v1",
          configuration: {
            audioMappingId: alignment.audioMappingId,
            videoMappingId: alignment.videoMappingId,
            commonOriginId: alignment.commonOriginId,
            outcome: alignment.outcome,
            gapsPreserved: alignment.gapsPreserved,
            offsetNumerator:
              alignment.offset === null ? null : alignment.offset.numerator.toString(),
            offsetDenominator:
              alignment.offset === null ? null : alignment.offset.denominator.toString(),
          },
        },
        explanation: {
          templateId: available ? "av-sync.available.v1" : "av-sync.abstained.v1",
          summary: available
            ? "A verified common-clock offset was mapped between complete stream coverage."
            : "Audio/video synchronization was not established.",
          limitations: [
            "This technical alignment does not establish authenticity, identity, manipulation or fraud.",
            "Unknown origins and unsupported codec/container paths remain abstentions.",
            alignment.reason,
          ],
        },
      },
    ],
    ruleTraces: [
      {
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        id: "av-sync-eligibility",
        ruleId: "source-clock-alignment-eligibility",
        ruleVersion: "1",
        inputEvidenceIds: [recordId],
        conditions: [
          {
            id: "source-clock-common-origin",
            description: "Both streams share a verified common origin and complete coverage.",
            evaluation: available ? "TRUE" : "FALSE",
            evidenceIds: [recordId],
          },
        ],
        outcome: available ? "SATISFIED" : "ABSTAINED",
        explanation: available
          ? "The source-clock service found a justified common-origin mapping."
          : "The source-clock service abstained because synchronization prerequisites were not satisfied.",
        abstentionReasons: available ? [] : [alignment.reason],
        conflictingEvidenceIds: [],
      },
    ],
  });

  return evidence;
}
