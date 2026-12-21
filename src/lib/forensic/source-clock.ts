export type StreamKind = "AUDIO" | "VIDEO" | "CONTAINER" | "UNKNOWN";

export type RationalTimeBase = {
  numerator: number;
  denominator: number;
};

export type RationalTimestamp = {
  numerator: bigint;
  denominator: bigint;
};

export type StreamMappingOrigin =
  "HTML_MEDIA_TIMELINE" | "DECODED_STREAM_ZERO" | "CONTAINER_PRESENTATION" | "UNSPECIFIED";

export type StreamMappingStatus = "VERIFIED" | "UNKNOWN" | "INCOMPLETE" | "INVALID";

export type SourceClockDiscontinuity = {
  start: RationalTimestamp;
  end: RationalTimestamp;
  reason: string;
};

export type RationalCoverageInterval = {
  start: RationalTimestamp;
  end: RationalTimestamp;
};

export type StreamTimelineMapping = {
  analysisRunId: string;
  sourceMediaSha256: string;
  stream: StreamKind;
  timelineId: string;
  origin: StreamMappingOrigin;
  mappingStatus: StreamMappingStatus;
  mappingMethod: string;
  mappingVersion: string;
  timeBase: RationalTimeBase;
  coverage: RationalCoverageInterval | null;
  gaps: RationalCoverageInterval[];
  discontinuities: SourceClockDiscontinuity[];
  uncertainty: RationalTimestamp | null;
  coverageComplete: boolean;
  verifiedCommonOriginId: string | null;
  decoderProvenance: string;
  container: string | null;
  codec: string | null;
  codecBoundaryTreatment: "VERIFIED" | "UNVERIFIED" | "UNSUPPORTED" | "NOT_APPLICABLE";
  primingSamples: bigint | null;
  preSkipSamples: bigint | null;
  finalDiscardSamples: bigint | null;
  editListVerified: boolean;
  gapHandlingVerified: boolean;
};

export type SynchronizationOutcome =
  | "AVAILABLE"
  | "INSUFFICIENT_TIMESTAMP_COVERAGE"
  | "UNKNOWN_SOURCE_ORIGIN"
  | "INCOMPATIBLE_CLOCK_DOMAINS"
  | "INVALID_TIMESTAMP"
  | "NON_MONOTONIC_TIMESTAMPS"
  | "MISSING_AUDIO"
  | "MISSING_VIDEO"
  | "DECODER_UNSUPPORTED"
  | "PACKET_GAPS"
  | "INCOMPLETE_STREAM_COVERAGE"
  | "PROCESSING_FAILED"
  | "CANCELLED";

export type SynchronizationAlignment = {
  outcome: SynchronizationOutcome;
  reason: string;
  audioMappingId: string | null;
  videoMappingId: string | null;
  commonOriginId: string | null;
  commonOrigin: StreamMappingOrigin | null;
  offset: RationalTimestamp | null;
  overlap: RationalCoverageInterval | null;
  uncertainty: RationalTimestamp | null;
  gapsPreserved: boolean;
};

export type SynchronizationSupportStatus =
  "IMPLEMENTED_AND_VERIFIED" | "IMPLEMENTED_WITH_LIMITATIONS" | "UNSUPPORTED_OR_UNVERIFIED";

export type SynchronizationSupportPath = {
  container: string;
  codec: string;
  status: SynchronizationSupportStatus;
  timestampMethod: string;
  limitations: string[];
  synchronizationEligible: boolean;
};

export const SYNCHRONIZATION_SUPPORT_MATRIX: readonly SynchronizationSupportPath[] = [
  {
    container: "MP4",
    codec: "H264/AAC",
    status: "UNSUPPORTED_OR_UNVERIFIED",
    timestampMethod:
      "Independent FFprobe/MP4Box research; browser presentation mapping remains incomplete.",
    limitations: [
      "AAC fixture edit-list and 1024-sample priming semantics remain unresolved.",
      "Requested offsets are not proven to equal presented source offsets.",
    ],
    synchronizationEligible: false,
  },
  {
    container: "Matroska",
    codec: "VP9/Opus",
    status: "UNSUPPORTED_OR_UNVERIFIED",
    timestampMethod:
      "Independent FFprobe/FFmpeg packet references; browser gap propagation remains incomplete.",
    limitations: [
      "Opus pre-skip, final discard and packet gaps are not preserved by the tested browser/candidate path.",
    ],
    synchronizationEligible: false,
  },
  {
    container: "WAV",
    codec: "PCM",
    status: "IMPLEMENTED_WITH_LIMITATIONS",
    timestampMethod: "File-relative decoded sample clock.",
    limitations: [
      "The WAV clock is file-relative and is not a proven common container/track-origin clock.",
      "No independently mapped video presentation timeline is established.",
    ],
    synchronizationEligible: false,
  },
  {
    container: "Browser HTMLMediaElement",
    codec: "Any decoded video/audio",
    status: "IMPLEMENTED_WITH_LIMITATIONS",
    timestampMethod: "Independent target-seek and decoded-buffer timestamps.",
    limitations: [
      "Post-seek currentTime and decoded AudioBuffer zero are distinct clock domains.",
      "The mapping to original stream PTS is unknown.",
    ],
    synchronizationEligible: false,
  },
  {
    container: "Matroska (research reference only)",
    codec: "H264/PCM-S16LE",
    status: "IMPLEMENTED_AND_VERIFIED",
    timestampMethod:
      "FFmpeg/FFprobe 9.1 offline synthetic reference evaluator; not the production browser decoder.",
    limitations: [
      "Verified only for the bounded synthetic H.264 and 48 kHz mono PCM fixture.",
      "This command-line evaluator is not integrated into browser analysis; production analysis still abstains.",
    ],
    synchronizationEligible: false,
  },
] as const;

function gcd(a: bigint, b: bigint): bigint {
  let left = a < 0n ? -a : a;
  let right = b < 0n ? -b : b;
  while (right !== 0n) {
    const remainder = left % right;
    left = right;
    right = remainder;
  }
  return left || 1n;
}

export function reduceRational(numerator: bigint, denominator: bigint): RationalTimestamp {
  if (denominator === 0n) {
    throw new Error("Rational denominator cannot be zero.");
  }
  const sign = denominator < 0n ? -1n : 1n;
  const num = numerator * sign;
  const den = denominator * sign;
  const divisor = gcd(num, den);
  return { numerator: num / divisor, denominator: den / divisor };
}

export function rationalTimeBase(numerator: number, denominator: number): RationalTimeBase {
  if (
    !Number.isSafeInteger(numerator) ||
    !Number.isSafeInteger(denominator) ||
    numerator <= 0 ||
    denominator <= 0
  ) {
    throw new Error("Time-base numerator and denominator must be positive safe integers.");
  }
  const result = reduceRational(BigInt(numerator), BigInt(denominator));
  return {
    numerator: Number(result.numerator),
    denominator: Number(result.denominator),
  };
}

export function normalizeTimestampTicks(
  ticks: number | bigint,
  timeBase: RationalTimeBase,
): RationalTimestamp {
  if (typeof ticks === "number" && (!Number.isFinite(ticks) || !Number.isSafeInteger(ticks))) {
    throw new Error("Timestamp ticks must be an integer.");
  }
  const integerTicks = typeof ticks === "bigint" ? ticks : BigInt(ticks);
  return reduceRational(integerTicks * BigInt(timeBase.numerator), BigInt(timeBase.denominator));
}

export function rationalToSeconds(timestamp: RationalTimestamp): number {
  return Number(timestamp.numerator) / Number(timestamp.denominator);
}

export function compareRational(left: RationalTimestamp, right: RationalTimestamp): number {
  if (left.denominator <= 0n || right.denominator <= 0n) {
    throw new Error("Rational timestamps require positive denominators.");
  }
  const leftNumerator = left.numerator * right.denominator;
  const rightNumerator = right.numerator * left.denominator;
  return leftNumerator === rightNumerator ? 0 : leftNumerator < rightNumerator ? -1 : 1;
}

export function subtractRational(
  left: RationalTimestamp,
  right: RationalTimestamp,
): RationalTimestamp {
  if (left.denominator <= 0n || right.denominator <= 0n) {
    throw new Error("Rational timestamps require positive denominators.");
  }
  return reduceRational(
    left.numerator * right.denominator - right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

export function addRational(left: RationalTimestamp, right: RationalTimestamp): RationalTimestamp {
  if (left.denominator <= 0n || right.denominator <= 0n) {
    throw new Error("Rational timestamps require positive denominators.");
  }
  return reduceRational(
    left.numerator * right.denominator + right.numerator * left.denominator,
    left.denominator * right.denominator,
  );
}

export function rationalInterval(
  start: RationalTimestamp,
  end: RationalTimestamp,
): RationalCoverageInterval {
  if (start.denominator <= 0n || end.denominator <= 0n) {
    throw new Error("Coverage interval timestamps require positive denominators.");
  }
  if (compareRational(end, start) < 0) {
    throw new Error("Coverage interval end precedes its start.");
  }
  return { start, end };
}

export function rationalIntervalDuration(interval: RationalCoverageInterval): RationalTimestamp {
  return subtractRational(interval.end, interval.start);
}

export function isValidRationalTimestamp(timestamp: RationalTimestamp | null): boolean {
  if (!timestamp) return false;
  if (timestamp.denominator <= 0n) return false;
  const seconds = Number(timestamp.numerator) / Number(timestamp.denominator);
  return Number.isFinite(seconds);
}

function isValidSourceSha256(value: string | null): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
}

function validateMapping(mapping: StreamTimelineMapping, expectedStream: StreamKind): boolean {
  if (
    !mapping.analysisRunId.trim() ||
    !mapping.timelineId.trim() ||
    !mapping.mappingMethod.trim() ||
    !mapping.mappingVersion.trim() ||
    !mapping.decoderProvenance.trim() ||
    !isValidSourceSha256(mapping.sourceMediaSha256) ||
    mapping.stream !== expectedStream
  ) {
    return false;
  }
  if (
    !Number.isSafeInteger(mapping.timeBase.numerator) ||
    !Number.isSafeInteger(mapping.timeBase.denominator) ||
    mapping.timeBase.numerator <= 0 ||
    mapping.timeBase.denominator <= 0
  ) {
    return false;
  }
  if (mapping.coverage) {
    if (
      !isValidRationalTimestamp(mapping.coverage.start) ||
      !isValidRationalTimestamp(mapping.coverage.end) ||
      compareRational(mapping.coverage.end, mapping.coverage.start) < 0
    ) {
      return false;
    }
  }
  if (
    mapping.uncertainty !== null &&
    (!isValidRationalTimestamp(mapping.uncertainty) || mapping.uncertainty.numerator < 0n)
  ) {
    return false;
  }
  for (const gap of mapping.gaps) {
    if (
      !isValidRationalTimestamp(gap.start) ||
      !isValidRationalTimestamp(gap.end) ||
      compareRational(gap.end, gap.start) < 0
    ) {
      return false;
    }
  }
  for (const discontinuity of mapping.discontinuities) {
    if (
      !isValidRationalTimestamp(discontinuity.start) ||
      !isValidRationalTimestamp(discontinuity.end) ||
      compareRational(discontinuity.end, discontinuity.start) < 0 ||
      !discontinuity.reason.trim()
    ) {
      return false;
    }
  }
  if (mapping.primingSamples !== null && mapping.primingSamples < 0n) {
    return false;
  }
  if (mapping.preSkipSamples !== null && mapping.preSkipSamples < 0n) {
    return false;
  }
  if (mapping.finalDiscardSamples !== null && mapping.finalDiscardSamples < 0n) {
    return false;
  }
  return true;
}

export function alignStreamMappings(input: {
  analysisRunId: string;
  sourceMediaSha256: string | null;
  audio: StreamTimelineMapping | null;
  video: StreamTimelineMapping | null;
  cancelled?: boolean;
  processingFailedReason?: string | null;
  decoderSupported?: boolean;
}): SynchronizationAlignment {
  if (input.cancelled) {
    return unavailableAlignment(input, "CANCELLED", "Synchronization was cancelled.");
  }
  if (input.processingFailedReason) {
    return unavailableAlignment(input, "PROCESSING_FAILED", input.processingFailedReason);
  }
  if (!input.audio) {
    return unavailableAlignment(input, "MISSING_AUDIO", "No audio timeline mapping was produced.");
  }
  if (!input.video) {
    return unavailableAlignment(input, "MISSING_VIDEO", "No video timeline mapping was produced.");
  }
  if (!isValidSourceSha256(input.sourceMediaSha256)) {
    return unavailableAlignment(
      input,
      "UNKNOWN_SOURCE_ORIGIN",
      "A source-media integrity identifier is unavailable.",
    );
  }
  if (!validateMapping(input.audio, "AUDIO") || !validateMapping(input.video, "VIDEO")) {
    return unavailableAlignment(
      input,
      "INCOMPATIBLE_CLOCK_DOMAINS",
      "Stream identity, time base, coverage, uncertainty or discontinuity metadata is inconsistent.",
    );
  }
  if (
    input.audio.analysisRunId !== input.analysisRunId ||
    input.video.analysisRunId !== input.analysisRunId
  ) {
    return unavailableAlignment(
      input,
      "INCOMPATIBLE_CLOCK_DOMAINS",
      "The audio and video mappings belong to different analysis runs.",
    );
  }
  if (
    input.audio.sourceMediaSha256 !== input.sourceMediaSha256 ||
    input.video.sourceMediaSha256 !== input.sourceMediaSha256
  ) {
    return unavailableAlignment(
      input,
      "INCOMPATIBLE_CLOCK_DOMAINS",
      "The audio and video mappings do not refer to the same source-media SHA-256.",
    );
  }
  if (input.decoderSupported === false) {
    return unavailableAlignment(
      input,
      "DECODER_UNSUPPORTED",
      "A tested decoder/demuxer path is unsupported or unverified.",
    );
  }
  if (input.audio.mappingStatus === "INVALID" || input.video.mappingStatus === "INVALID") {
    return unavailableAlignment(
      input,
      "INVALID_TIMESTAMP",
      "One timeline mapping contains invalid or non-finite timestamp metadata.",
    );
  }
  if (
    input.audio.origin !== "CONTAINER_PRESENTATION" ||
    input.video.origin !== "CONTAINER_PRESENTATION"
  ) {
    return unavailableAlignment(
      input,
      "UNKNOWN_SOURCE_ORIGIN",
      "Only independently verified container-presentation mappings can establish a common source-clock origin.",
    );
  }
  if (input.audio.mappingStatus !== "VERIFIED" || input.video.mappingStatus !== "VERIFIED") {
    return unavailableAlignment(
      input,
      "INSUFFICIENT_TIMESTAMP_COVERAGE",
      "A timeline mapping is incomplete, unknown, or has not been verified.",
    );
  }
  if (
    input.audio.codecBoundaryTreatment !== "VERIFIED" ||
    input.video.codecBoundaryTreatment !== "VERIFIED"
  ) {
    return unavailableAlignment(
      input,
      "DECODER_UNSUPPORTED",
      "Codec priming, edit-list, pre-skip, final-trimming or gap handling is unresolved.",
    );
  }
  if (
    !input.audio.editListVerified ||
    !input.video.editListVerified ||
    !input.audio.gapHandlingVerified ||
    !input.video.gapHandlingVerified ||
    input.audio.primingSamples === null ||
    input.video.primingSamples === null ||
    input.audio.preSkipSamples === null ||
    input.video.preSkipSamples === null ||
    input.audio.finalDiscardSamples === null ||
    input.video.finalDiscardSamples === null
  ) {
    return unavailableAlignment(
      input,
      "DECODER_UNSUPPORTED",
      "Verified codec boundary metadata is incomplete.",
    );
  }

  const commonOriginId =
    input.audio.verifiedCommonOriginId &&
    input.audio.verifiedCommonOriginId === input.video.verifiedCommonOriginId
      ? input.audio.verifiedCommonOriginId
      : null;
  if (!commonOriginId) {
    return unavailableAlignment(
      input,
      "INCOMPATIBLE_CLOCK_DOMAINS",
      "The streams do not expose the same verified common-origin mapping.",
    );
  }
  if (input.audio.origin !== input.video.origin) {
    return unavailableAlignment(
      input,
      "INCOMPATIBLE_CLOCK_DOMAINS",
      "The stream mappings do not expose the same concrete origin.",
    );
  }
  if (
    input.audio.gaps.length > 0 ||
    input.video.gaps.length > 0 ||
    input.audio.discontinuities.length > 0 ||
    input.video.discontinuities.length > 0
  ) {
    return unavailableAlignment(
      input,
      "PACKET_GAPS",
      "Packet gaps or discontinuities exist and are preserved as unresolved coverage.",
    );
  }
  if (!input.audio.coverageComplete || !input.video.coverageComplete) {
    return unavailableAlignment(
      input,
      "INCOMPLETE_STREAM_COVERAGE",
      "One or both stream timelines have incomplete coverage.",
    );
  }
  if (!input.audio.coverage || !input.video.coverage) {
    return unavailableAlignment(
      input,
      "INSUFFICIENT_TIMESTAMP_COVERAGE",
      "Coverage intervals are unavailable.",
    );
  }

  const audioValid =
    isValidRationalTimestamp(input.audio.coverage.start) &&
    isValidRationalTimestamp(input.audio.coverage.end) &&
    compareRational(input.audio.coverage.end, input.audio.coverage.start) >= 0;
  const videoValid =
    isValidRationalTimestamp(input.video.coverage.start) &&
    isValidRationalTimestamp(input.video.coverage.end) &&
    compareRational(input.video.coverage.end, input.video.coverage.start) >= 0;
  if (!audioValid || !videoValid) {
    return unavailableAlignment(
      input,
      "INVALID_TIMESTAMP",
      "Coverage start or end timestamps are missing or invalid.",
    );
  }

  if (
    compareRational(input.audio.coverage.end, input.audio.coverage.start) < 0 ||
    compareRational(input.video.coverage.end, input.video.coverage.start) < 0
  ) {
    return unavailableAlignment(
      input,
      "NON_MONOTONIC_TIMESTAMPS",
      "Coverage endpoints are not monotonically ordered.",
    );
  }

  const overlapStart =
    compareRational(input.audio.coverage.start, input.video.coverage.start) >= 0
      ? input.audio.coverage.start
      : input.video.coverage.start;
  const overlapEnd =
    compareRational(input.audio.coverage.end, input.video.coverage.end) <= 0
      ? input.audio.coverage.end
      : input.video.coverage.end;
  if (compareRational(overlapEnd, overlapStart) < 0) {
    return unavailableAlignment(
      input,
      "INSUFFICIENT_TIMESTAMP_COVERAGE",
      "Audio and video coverage do not overlap.",
    );
  }

  const offset = subtractRational(input.video.coverage.start, input.audio.coverage.start);
  const audioUncertainty = input.audio.uncertainty ?? { numerator: 0n, denominator: 1n };
  const videoUncertainty = input.video.uncertainty ?? { numerator: 0n, denominator: 1n };
  const uncertainty = addRational(audioUncertainty, videoUncertainty);
  if (
    !Number.isFinite(rationalToSeconds(offset)) ||
    !Number.isFinite(rationalToSeconds(uncertainty))
  ) {
    return unavailableAlignment(
      input,
      "INVALID_TIMESTAMP",
      "Calculated offset or uncertainty exceeds finite evidence-number range.",
    );
  }
  return {
    outcome: "AVAILABLE",
    reason:
      "Both verified mappings expose the same source origin and complete overlapping coverage.",
    audioMappingId: input.audio.timelineId,
    videoMappingId: input.video.timelineId,
    commonOriginId,
    commonOrigin: input.audio.origin,
    offset,
    overlap: rationalInterval(overlapStart, overlapEnd),
    uncertainty,
    gapsPreserved: true,
  };
}

function unavailableAlignment(
  input: {
    analysisRunId: string;
    sourceMediaSha256: string | null;
    audio: StreamTimelineMapping | null;
    video: StreamTimelineMapping | null;
  },
  outcome: SynchronizationOutcome,
  reason: string,
): SynchronizationAlignment {
  return {
    outcome,
    reason,
    audioMappingId: input.audio?.timelineId ?? null,
    videoMappingId: input.video?.timelineId ?? null,
    commonOriginId: null,
    commonOrigin: null,
    offset: null,
    overlap: null,
    uncertainty: null,
    gapsPreserved:
      (input.audio?.gaps.length ?? 0) + (input.video?.gaps.length ?? 0) > 0 ||
      (input.audio?.discontinuities.length ?? 0) + (input.video?.discontinuities.length ?? 0) > 0,
  };
}
