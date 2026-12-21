export function compareTimestamp(expectedSec, observedSec, toleranceSec) {
  if (
    !Number.isFinite(expectedSec) ||
    !Number.isFinite(observedSec) ||
    !Number.isFinite(toleranceSec) ||
    toleranceSec < 0
  ) {
    return {
      status: "ABSTAINED",
      errorSec: null,
      reason: "Expected, observed, or tolerance timestamp is missing or invalid.",
    };
  }

  const errorSec = observedSec - expectedSec;
  return {
    status: Math.abs(errorSec) <= toleranceSec ? "PASS" : "FAIL",
    errorSec,
    toleranceSec,
    reason: null,
  };
}

export function summarizeSegments(segments, gapToleranceSec = 0) {
  if (!Array.isArray(segments) || segments.length === 0) {
    return {
      status: "ABSTAINED",
      startSec: null,
      endSec: null,
      gaps: [],
      reason: "No decoded segments are available.",
    };
  }
  if (!Number.isFinite(gapToleranceSec) || gapToleranceSec < 0) {
    return {
      status: "ABSTAINED",
      startSec: null,
      endSec: null,
      gaps: [],
      reason: "Gap tolerance is missing or invalid.",
    };
  }

  for (const segment of segments) {
    if (
      !Number.isFinite(segment?.timestampSec) ||
      !Number.isFinite(segment?.durationSec) ||
      segment.durationSec <= 0
    ) {
      return {
        status: "ABSTAINED",
        startSec: null,
        endSec: null,
        gaps: [],
        reason: "A segment timestamp or duration is missing or invalid.",
      };
    }
  }

  for (let index = 1; index < segments.length; index += 1) {
    if (segments[index].timestampSec < segments[index - 1].timestampSec) {
      return {
        status: "ABSTAINED",
        startSec: null,
        endSec: null,
        gaps: [],
        reason: "Segment timestamps are inconsistent with presentation order.",
      };
    }
  }

  const ordered = segments;
  const gaps = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    const deltaSec = current.timestampSec - (previous.timestampSec + previous.durationSec);
    if (deltaSec > gapToleranceSec) {
      gaps.push({ afterSegment: index - 1, beforeSegment: index, durationSec: deltaSec });
    }
  }

  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  return {
    status: "AVAILABLE",
    startSec: first.timestampSec,
    endSec: last.timestampSec + last.durationSec,
    gaps,
    reason: null,
  };
}

export function compareGaps(expectedGaps, observedGaps, toleranceSec) {
  if (
    !Array.isArray(expectedGaps) ||
    !Array.isArray(observedGaps) ||
    !Number.isFinite(toleranceSec) ||
    toleranceSec < 0
  ) {
    return { status: "ABSTAINED", reason: "Gap references or tolerance are unavailable." };
  }
  if (expectedGaps.length !== observedGaps.length) {
    return {
      status: "FAIL",
      reason: `Expected ${expectedGaps.length} gaps but observed ${observedGaps.length}.`,
    };
  }

  const errors = expectedGaps.map(
    (expected, index) => observedGaps[index]?.durationSec - expected.durationSec,
  );
  if (errors.some((error) => !Number.isFinite(error))) {
    return { status: "ABSTAINED", reason: "A gap duration is missing or invalid." };
  }
  if (
    expectedGaps.some(
      (expected, index) =>
        expected.afterSegment !== undefined &&
        observedGaps[index].afterSegment !== expected.afterSegment,
    )
  ) {
    return { status: "FAIL", reason: "A discontinuity occurred at a different segment boundary." };
  }
  return {
    status: errors.every((error) => Math.abs(error) <= toleranceSec) ? "PASS" : "FAIL",
    errorsSec: errors,
    toleranceSec,
    reason: null,
  };
}
