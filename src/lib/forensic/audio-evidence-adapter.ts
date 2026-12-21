import {
  EVIDENCE_SCHEMA_VERSION,
  type EvidenceBundle,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";
import {
  AUDIO_FEATURE_ENGINE_VERSION,
  AUDIO_FEATURE_METHOD_VERSION,
  AUDIO_FRAME_DURATION_MS,
  AUDIO_FRAME_HOP_MS,
  AUDIO_LOG_ENERGY_FLOOR_DBFS,
  AUDIO_PREPROCESSING_VERSION,
  AUDIO_TARGET_SAMPLE_RATE_HZ,
  type AudioFeatureResult,
  type AudioProcessingStatus,
} from "@/lib/forensic/audio-features";

const AUDIO_TIME_BASE = {
  stream: "AUDIO" as const,
  clockId: "audio-decoded-buffer-relative",
  origin: "UNSPECIFIED" as const,
  description:
    "Relative time from the first decoded AudioBuffer sample; mapping to original media timestamps and any container or track offset are unavailable.",
};

const METHOD = {
  id: "meetshield-audio-log-energy",
  version: AUDIO_FEATURE_METHOD_VERSION,
  evaluationStatus: "EXPERIMENTAL" as const,
  evaluationReference: null,
};

const ENGINE = {
  id: "meetshield-audio-feature-extractor",
  version: AUDIO_FEATURE_ENGINE_VERSION,
};

function unavailableCategory(status: AudioProcessingStatus): string {
  switch (status) {
    case "NO_AUDIO_STREAM":
      return "audio_no_stream";
    case "UNSUPPORTED":
      return "audio_unsupported";
    case "DECODE_FAILED":
      return "audio_decode_failed";
    case "PROCESSING_FAILED":
      return "audio_processing_failed";
    case "CANCELLED":
      return "audio_cancelled";
    case "AVAILABLE":
    case "INSUFFICIENT_QUALITY":
      return "audio_processing_status";
    default:
      return "audio_processing_status";
  }
}

function sourceInterval(startSec: number | null, endSec: number | null) {
  if (
    startSec === null ||
    endSec === null ||
    !Number.isFinite(startSec) ||
    !Number.isFinite(endSec) ||
    startSec < 0 ||
    endSec < startSec
  ) {
    return null;
  }
  return {
    timeBase: AUDIO_TIME_BASE,
    startSec,
    endSec,
    requestedStartSec: startSec,
    requestedEndSec: endSec,
  };
}

function preprocessingConfiguration(
  result: AudioFeatureResult,
  extra: Record<string, string | number | boolean | null> = {},
) {
  return {
    sourceSampleRateHz: result.sourceSampleRateHz,
    targetSampleRateHz: result.targetSampleRateHz,
    channelCount: result.channelCount,
    frameDurationMs: AUDIO_FRAME_DURATION_MS,
    hopIntervalMs: AUDIO_FRAME_HOP_MS,
    channelDownmix: "arithmetic_mean",
    resampling: "overlap_weighted_sample_area_average",
    logEnergyNormalization: `PCM full-scale dBFS with a ${AUDIO_LOG_ENERGY_FLOOR_DBFS} dBFS numerical floor`,
    ...extra,
  };
}

function makeRecord(params: {
  id: string;
  branch: EvidenceRecord["branch"];
  category: string;
  status: EvidenceRecord["status"];
  metric: string;
  value: number | null;
  unit: string;
  startSec: number | null;
  endSec: number | null;
  qualityConditions: EvidenceRecord["quality"]["conditions"];
  qualitySummary: string;
  summary: string;
  limitations: string[];
  uncertaintyExplanation: string;
  configuration: Record<string, string | number | boolean | null>;
}): EvidenceRecord {
  const qualityStatus =
    params.status === "AVAILABLE"
      ? "PASS"
      : params.status === "UNAVAILABLE"
        ? "UNASSESSED"
        : "FAIL";
  const conditions =
    qualityStatus === "UNASSESSED"
      ? params.qualityConditions.map((condition) => ({
          ...condition,
          status: "NOT_EVALUATED" as const,
          observed: null,
        }))
      : params.qualityConditions;

  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: params.id,
    branch: params.branch,
    category: params.category,
    status: params.status,
    measurement: { metric: params.metric, value: params.value, unit: params.unit },
    sourceInterval: sourceInterval(params.startSec, params.endSec),
    quality: {
      status: qualityStatus,
      conditions,
      summary: params.qualitySummary,
    },
    uncertainty: {
      kind: "NOT_QUANTIFIED",
      lowerBound: null,
      upperBound: null,
      unit: null,
      intervalCoverage: null,
      explanation: params.uncertaintyExplanation,
    },
    method: METHOD,
    engine: ENGINE,
    preprocessing: {
      id: "mono-16khz-audio-framing",
      version: AUDIO_PREPROCESSING_VERSION,
      configuration: params.configuration,
    },
    explanation: {
      templateId: "audio.measurement.v1",
      summary: params.summary,
      limitations: params.limitations,
    },
  } satisfies EvidenceRecord;
}

function unavailableRecord(result: AudioFeatureResult): EvidenceRecord {
  const category = unavailableCategory(result.status);
  const reason = result.reason ?? "Audio measurements were unavailable.";
  return makeRecord({
    id: "audio-processing-status",
    branch: "AUDIO_SIGNAL",
    category,
    status: "UNAVAILABLE",
    metric: "audio_processing_status",
    value: null,
    unit: "status",
    startSec: null,
    endSec: null,
    qualityConditions: [
      {
        id: "AUDIO_PROCESSING",
        status: "NOT_EVALUATED",
        description: "Audio decoding and feature processing completed.",
        observed: null,
      },
    ],
    qualitySummary: reason,
    summary: reason,
    limitations: [
      "No audio-energy value was measured.",
      "Audio processing availability does not imply speech, speaker identity, emotion, or manipulation.",
    ],
    uncertaintyExplanation: "No measurement exists from which to estimate uncertainty.",
    configuration: preprocessingConfiguration(result, {
      processingStatus: result.status,
      failureReason: reason,
    }),
  });
}

function createFrameRecord(
  result: AudioFeatureResult,
  frame: AudioFeatureResult["frames"][number],
) {
  const validTimestamp =
    frame.startSec !== null &&
    frame.endSec !== null &&
    Number.isFinite(frame.startSec) &&
    Number.isFinite(frame.endSec) &&
    frame.startSec >= 0 &&
    frame.endSec >= frame.startSec;
  const available = frame.status === "AVAILABLE" && validTimestamp;
  const status = available ? "AVAILABLE" : "INSUFFICIENT_QUALITY";
  const conditions: EvidenceRecord["quality"]["conditions"] = [
    {
      id: "FRAME_SAMPLES_VALID",
      status: frame.invalidSampleCount === 0 ? "PASS" : "FAIL",
      description: "Every decoded sample in this complete analysis frame was finite.",
      observed: `${frame.invalidSampleCount} invalid samples`,
    },
    {
      id: "AUDIO_TIMESTAMP_VALID",
      status: validTimestamp ? "PASS" : "FAIL",
      description: "The frame has a valid decoded-audio source interval.",
      observed: validTimestamp ? `${frame.startSec}–${frame.endSec} seconds` : null,
    },
  ];

  return makeRecord({
    id: `audio-frame-${String(frame.frameIndex + 1).padStart(5, "0")}`,
    branch: "AUDIO_SIGNAL",
    category: validTimestamp ? "audio_frame_log_energy" : "audio_frame_invalid_timestamp",
    status,
    metric: "log_energy",
    value: available ? frame.logEnergyDbfs : null,
    unit: "dBFS",
    startSec: validTimestamp ? frame.startSec : null,
    endSec: validTimestamp ? frame.endSec : null,
    qualityConditions: conditions,
    qualitySummary: available
      ? "The complete frame was measured from finite, resampled mono audio."
      : "This frame is incomplete or contains unavailable samples or timestamps.",
    summary: available
      ? "Log energy was measured over one 25 ms audio frame."
      : "The frame measurement is unavailable because its samples or timestamp were invalid.",
    limitations: [
      "Log energy is an amplitude measurement; it does not detect speech or spoken content.",
      "Audio observations do not identify a speaker or indicate emotion, authenticity, or manipulation.",
      "The decoded-stream clock does not establish a container track offset.",
      "Area-weighted averaging is a simple deterministic resampler without independent validation.",
    ],
    uncertaintyExplanation: "No independent empirical uncertainty estimate is available.",
    configuration: preprocessingConfiguration(result, {
      frameIndex: frame.frameIndex,
      requestedStartSec: frame.startSec,
      requestedEndSec: frame.endSec,
      actualStartSec: frame.startSec,
      actualEndSec: frame.endSec,
      invalidSampleCount: frame.invalidSampleCount,
      rmsAmplitude: frame.rmsAmplitude,
      peakAmplitude: frame.peakAmplitude,
      clippedSampleFraction: frame.clippedSampleFraction,
    }),
  });
}

function createSummaryRecords(result: AudioFeatureResult): EvidenceRecord[] {
  const qualityConditions: EvidenceRecord["quality"]["conditions"] = [
    {
      id: "FINITE_AUDIO_SAMPLES",
      status: result.invalidSampleCount === 0 ? "PASS" : "FAIL",
      description: "Resampled audio samples used by the summary are finite.",
      observed: `${result.validSampleCount} of ${result.sampleCount} samples`,
    },
    {
      id: "COMPLETE_AUDIO_FRAMES",
      status:
        result.frameCount > 0 && result.validFrameCount === result.frameCount ? "PASS" : "FAIL",
      description: "The requested 25 ms frames at 10 ms hops were available for analysis.",
      observed: `${result.validFrameCount} of ${result.frameCount} complete frames`,
    },
    ...(result.status === "AVAILABLE"
      ? []
      : [
          {
            id: "AUDIO_SIGNAL_QUALITY" as const,
            status: "FAIL" as const,
            description:
              "Overall decoded audio dynamic range and clipping stayed within screening thresholds.",
            observed: result.reason ?? "Audio signal quality fell below screening thresholds.",
          },
        ]),
  ];
  const summaryStatus = result.status === "AVAILABLE" ? "AVAILABLE" : "INSUFFICIENT_QUALITY";
  const startSec = result.sourceDurationSec === null ? null : 0;
  const endSec = result.sourceDurationSec;
  const summary = [
    {
      id: "audio-summary-rms",
      category: "audio_rms_summary",
      metric: "rms_amplitude",
      value: result.rmsAmplitude,
      unit: "normalized_amplitude",
      description: "Overall RMS amplitude across finite resampled mono samples.",
    },
    {
      id: "audio-summary-peak",
      category: "audio_peak_summary",
      metric: "peak_amplitude",
      value: result.peakAmplitude,
      unit: "normalized_amplitude",
      description: "Maximum absolute amplitude across finite resampled mono samples.",
    },
    {
      id: "audio-summary-clipping",
      category: "audio_clipping_summary",
      metric: "clipped_sample_fraction",
      value: result.clippedSampleFraction,
      unit: "fraction",
      description: "Fraction of finite resampled samples at or above full-scale magnitude.",
    },
    {
      id: "audio-summary-coverage",
      category: "audio_frame_coverage",
      metric: "valid_frame_fraction",
      value: result.frameCoverageFraction,
      unit: "fraction",
      description: "Fraction of complete 25 ms frames with finite measurements.",
    },
    {
      id: "audio-summary-frame-count",
      category: "audio_frame_count",
      metric: "complete_frame_count",
      value: result.frameCount,
      unit: "frames",
      description: "Number of complete 25 ms frames at a 10 ms hop.",
    },
  ] as const;

  return summary.map((item) =>
    makeRecord({
      id: item.id,
      branch: "MEDIA_QUALITY",
      category: item.category,
      status: summaryStatus,
      metric: item.metric,
      value: item.value,
      unit: item.unit,
      startSec,
      endSec,
      qualityConditions,
      qualitySummary:
        result.status === "AVAILABLE"
          ? "Audio framing and sample-validity checks passed."
          : (result.reason ?? "Audio frame coverage or sample quality was insufficient."),
      summary: item.description,
      limitations: [
        "These values describe decoded audio amplitude and framing only.",
        "They do not detect speech, identify speakers, or indicate emotion, authenticity, or manipulation.",
        "Area-weighted averaging is a simple deterministic resampler without independent validation.",
      ],
      uncertaintyExplanation: "No independent empirical uncertainty estimate is available.",
      configuration: preprocessingConfiguration(result, {
        sourceDurationSec: result.sourceDurationSec,
        sampleCount: result.sampleCount,
        validSampleCount: result.validSampleCount,
        invalidSampleCount: result.invalidSampleCount,
        frameCount: result.frameCount,
        validFrameCount: result.validFrameCount,
        frameCoverageFraction: result.frameCoverageFraction,
      }),
    }),
  );
}

export function createAudioEvidenceBundle(result: AudioFeatureResult): EvidenceBundle {
  const evidence =
    result.status === "AVAILABLE" || result.status === "INSUFFICIENT_QUALITY"
      ? [
          ...result.frames.map((frame) => createFrameRecord(result, frame)),
          ...createSummaryRecords(result),
        ]
      : [unavailableRecord(result)];
  const summaryIds = evidence
    .filter((record) => record.branch === "MEDIA_QUALITY")
    .map((record) => record.id);
  const representativeFrameIds = evidence
    .filter((record) => record.branch === "AUDIO_SIGNAL")
    .filter((record, index, frames) => index < 5 || index >= frames.length - 5)
    .map((record) => record.id);
  const evidenceIds = [...summaryIds, ...representativeFrameIds];
  if (evidenceIds.length === 0 && evidence[0]) evidenceIds.push(evidence[0].id);
  const abstained = result.status !== "AVAILABLE";
  const reason =
    result.reason ?? "Audio feature extraction did not provide complete, finite measurements.";

  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    evidence,
    ruleTraces: [
      {
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        id: abstained ? "audio-evidence-abstention" : "audio-evidence-complete",
        ruleId: "audio-feature-processing",
        ruleVersion: AUDIO_FEATURE_ENGINE_VERSION,
        inputEvidenceIds: evidenceIds,
        conditions: [
          {
            id: "audio-frame-processing-complete",
            description:
              "Audio frame coverage and representative frame-quality checks were processed.",
            evaluation: abstained ? "FALSE" : "TRUE",
            evidenceIds,
          },
        ],
        outcome: abstained ? "ABSTAINED" : "SATISFIED",
        explanation:
          "This trace references the run-level summary and a bounded set of representative frames; it describes local audio processing completeness only and makes no statement about speech, speaker identity, authenticity, or manipulation.",
        abstentionReasons: abstained ? [reason] : [],
        conflictingEvidenceIds: [],
      },
    ],
  } satisfies EvidenceBundle;
}
