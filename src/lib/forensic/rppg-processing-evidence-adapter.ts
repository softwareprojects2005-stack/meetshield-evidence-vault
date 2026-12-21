import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  EvidenceRecordSchema,
  type EvidenceBundle,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";
import {
  RPPG_PROCESSING_CONFIG_VERSION,
  RPPG_PROCESSING_ENGINE_VERSION,
  type RppgProcessingResult,
} from "@/lib/forensic/rppg-processing";

const VIDEO_TIME_BASE = {
  stream: "VIDEO" as const,
  clockId: "video-html-media-timeline",
  origin: "HTML_MEDIA_TIMELINE" as const,
  description:
    "Processed timestamps are resampled on the HTML media timeline and are not container PTS.",
};

export function createRppgProcessingEvidenceBundle(result: RppgProcessingResult): EvidenceBundle {
  const recordStatus =
    result.status === "AVAILABLE"
      ? ("AVAILABLE" as const)
      : result.status === "AVAILABLE_WITH_LIMITATIONS"
        ? ("INCONCLUSIVE" as const)
        : result.status === "INSUFFICIENT_QUALITY"
          ? ("INSUFFICIENT_QUALITY" as const)
          : ("UNAVAILABLE" as const);
  const qualityStatus =
    recordStatus === "UNAVAILABLE"
      ? ("UNASSESSED" as const)
      : result.qualityConditions.some((condition) => condition.status === "FAIL")
        ? ("FAIL" as const)
        : recordStatus === "INCONCLUSIVE" ||
            result.qualityConditions.some((condition) => condition.status === "NOT_EVALUATED")
          ? ("LIMITED" as const)
          : ("PASS" as const);

  const start =
    result.processedTimestampsSec.length === 0 ? null : Math.min(...result.processedTimestampsSec);
  const end =
    result.processedTimestampsSec.length === 0 ? null : Math.max(...result.processedTimestampsSec);
  const sourceInterval =
    start === null || end === null
      ? null
      : {
          timeBase: VIDEO_TIME_BASE,
          startSec: start,
          endSec: end,
        };

  const conditions = result.qualityConditions.map((condition) => ({
    id: condition.id,
    status: condition.status,
    description: condition.description,
    observed: condition.observed,
  }));

  const measurements = [
    [
      "rppg_effective_input_sample_rate",
      result.effectiveInputRateHz,
      "Hz",
      "Measured effective sample rate from distinct valid acquisition timestamps.",
    ],
    [
      "rppg_uniform_processing_rate",
      result.uniformProcessingRateHz,
      "Hz",
      "Uniform processing-grid rate after disclosed linear interpolation.",
    ],
    [
      "rppg_processing_duration",
      result.analysisDurationSec,
      "seconds",
      "Usable span of the resampled optical processing window.",
    ],
    [
      "rppg_maximum_observed_gap",
      result.maximumObservedGapSec,
      "seconds",
      "Largest interval between adjacent valid acquisition timestamps before resampling.",
    ],
    [
      "rppg_frequency_resolution",
      result.frequencyResolutionHz,
      "Hz",
      "Frequency-bin spacing of the experimental FFT analysis.",
    ],
    [
      "rppg_dominant_supported_frequency",
      result.dominantFrequencyHz,
      "Hz",
      "Dominant 0.5–3 Hz spectrum component; no BPM or physiology is inferred.",
    ],
    [
      "rppg_spectral_peak_prominence",
      result.spectralPeakProminence,
      "ratio",
      "Dominant-bin power divided by median 0.5–3 Hz bin power.",
    ],
    [
      "rppg_spectral_concentration",
      result.spectralConcentration,
      "fraction",
      "Dominant-bin power divided by total 0.5–3 Hz bin power.",
    ],
  ] as const;

  const evidence = measurements.map(([metric, value, unit, summary], index): EvidenceRecord => {
    const available = recordStatus === "AVAILABLE" || recordStatus === "INCONCLUSIVE";
    return EvidenceRecordSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      id: `rppg-processing-${String(index + 1).padStart(3, "0")}`,
      branch: "RPPG",
      category: "rppg_temporal_processing",
      status: available && value !== null ? recordStatus : "UNAVAILABLE",
      measurement: {
        metric,
        value: available && value !== null ? value : null,
        unit,
      },
      sourceInterval,
      quality: {
        status: recordStatus === "UNAVAILABLE" ? "UNASSESSED" : qualityStatus,
        conditions:
          recordStatus === "UNAVAILABLE"
            ? result.qualityConditions.map((condition) => ({
                id: condition.id,
                status: "NOT_EVALUATED" as const,
                description: condition.description,
                observed: null,
              }))
            : conditions,
        summary,
      },
      uncertainty: {
        kind: "NOT_QUANTIFIED",
        lowerBound: null,
        upperBound: null,
        unit: null,
        intervalCoverage: null,
        explanation:
          "Frequency-domain output has no independently evaluated physiological or empirical uncertainty.",
      },
      method: {
        id: "rppg-pos-spectral-processing",
        version: RPPG_PROCESSING_ENGINE_VERSION,
        evaluationStatus: "EXPERIMENTAL",
        evaluationReference: null,
      },
      engine: {
        id: "meetshield-rppg-processor",
        version: RPPG_PROCESSING_ENGINE_VERSION,
      },
      preprocessing: {
        id: "pos-detrend-hann-linear-fft",
        version: RPPG_PROCESSING_CONFIG_VERSION,
        configuration: {
          channelCombination: "2G-R-B",
          resampling: "linear",
          detrending: "linear",
          window: "Hann",
          fft: "radix-2",
          bandLowHz: 0.5,
          bandHighHz: 3.0,
          peakProminenceMinimum: 3,
          spectralConcentrationMinimum: 0.15,
          processorStatus: result.processorStatus,
        },
      },
      explanation: {
        templateId: "rppg.processing.experimental.v1",
        summary:
          recordStatus === "AVAILABLE"
            ? "Experimental processed optical signal and supported frequency-domain evidence were produced."
            : "The processed optical signal did not reach a fully available state.",
        limitations: [
          "A spectral component is not a physiological pulse estimate.",
          "No BPM, heart-rate, health or authenticity claim is made.",
          "Linear resampling is disclosed and is not retained as acquired frame evidence.",
          ...result.limitations,
        ],
      },
    });
  });

  const inputIds = evidence.map((record) => record.id);
  const hasFailure = conditions.some((condition) => condition.status === "FAIL");
  const outcome =
    recordStatus === "AVAILABLE"
      ? ("SATISFIED" as const)
      : recordStatus === "INCONCLUSIVE"
        ? ("INCONCLUSIVE" as const)
        : ("ABSTAINED" as const);

  return EvidenceBundleSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    evidence,
    ruleTraces: [
      {
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        id: "rppg-processing-quality-trace",
        ruleId: "meetshield-rppg-processing-gates-v1",
        ruleVersion: RPPG_PROCESSING_CONFIG_VERSION,
        inputEvidenceIds: inputIds,
        conditions: [
          {
            id: "processing_engineering_quality",
            description:
              "Measured sampling and processed signal quality support an experimental spectrum.",
            evaluation: hasFailure
              ? "FALSE"
              : conditions.some((condition) => condition.status === "NOT_EVALUATED")
                ? "UNKNOWN"
                : "TRUE",
            evidenceIds: inputIds,
          },
        ],
        outcome,
        explanation:
          "The trace describes engineering spectral processing quality only; it is not physiological evidence.",
        abstentionReasons:
          outcome === "SATISFIED"
            ? []
            : [
                "The processed optical signal did not meet the complete engineering quality gates.",
                "No physiological or authenticity interpretation is permitted.",
              ],
        conflictingEvidenceIds: [],
      },
    ],
  });
}
